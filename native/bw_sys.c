#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

static int g_tx_fd = -1;
static int g_rx_fd = -1;
static pid_t g_app_pid = -1;

static void close_if_open(int* fd) {
  if (*fd >= 0) {
    close(*fd);
    *fd = -1;
  }
}

int32_t bw_harden(void) {
  struct rlimit rl;
  rl.rlim_cur = 0;
  rl.rlim_max = 0;
  int r1 = setrlimit(RLIMIT_CORE, &rl);
  int r2 = prctl(PR_SET_DUMPABLE, 0, 0, 0, 0);
  signal(SIGPIPE, SIG_IGN);
  return (r1 == 0 && r2 == 0) ? 0 : -1;
}

void bw_zero_bytes(uint8_t* ptr, size_t len) {
  if (ptr != NULL && len > 0) {
    explicit_bzero(ptr, len);
  }
}

/*
 * Spawns `flatpak run com.bitwarden.desktop --remote-debugging-pipe ...`
 * with UNIX socketpairs placed on fd 3 (app read) and fd 4 (app write).
 * Using socketpair instead of pipe prevents other processes from reopening
 * the control channel via /proc/<pid>/fd.
 *
 * `extra_args` is a NUL-delimited sequence of extra arguments (may be empty).
 */
int32_t bw_spawn_app(const uint8_t* extra_args, size_t extra_len) {
  close_if_open(&g_tx_fd);
  close_if_open(&g_rx_fd);
  g_app_pid = -1;

  int to_app[2] = {-1, -1};
  int from_app[2] = {-1, -1};
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, to_app) != 0) {
    return -1;
  }
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, from_app) != 0) {
    close(to_app[0]);
    close(to_app[1]);
    return -1;
  }

  /* Move child ends above fd 50 so dup2 to 3 and 4 never clobbers either one. */
  int child_in = fcntl(to_app[0], F_DUPFD, 50);
  int child_out = fcntl(from_app[1], F_DUPFD, 50);
  if (child_in < 0 || child_out < 0) {
    if (child_in >= 0) close(child_in);
    if (child_out >= 0) close(child_out);
    close(to_app[0]);
    close(to_app[1]);
    close(from_app[0]);
    close(from_app[1]);
    return -1;
  }

  /* Prepare argv before fork so the child stays strictly async-signal-safe. */
  char* extra_copy = NULL;
  char* argv[72];
  size_t argc = 0;
  argv[argc++] = (char*)"flatpak";
  argv[argc++] = (char*)"run";
  argv[argc++] = (char*)"com.bitwarden.desktop";
  argv[argc++] = (char*)"--remote-debugging-pipe";

  if (extra_args != NULL && extra_len > 0) {
    extra_copy = (char*)malloc(extra_len + 1);
    if (extra_copy == NULL) {
      close(child_in);
      close(child_out);
      close(to_app[0]);
      close(to_app[1]);
      close(from_app[0]);
      close(from_app[1]);
      return -1;
    }
    memcpy(extra_copy, extra_args, extra_len);
    extra_copy[extra_len] = '\0';

    size_t pos = 0;
    while (pos < extra_len && argc < 70) {
      if (extra_copy[pos] == '\0') {
        pos++;
        continue;
      }
      argv[argc++] = extra_copy + pos;
      while (pos < extra_len && extra_copy[pos] != '\0') {
        pos++;
      }
    }
  }
  argv[argc] = NULL;

  pid_t pid = fork();
  if (pid < 0) {
    free(extra_copy);
    close(child_in);
    close(child_out);
    close(to_app[0]);
    close(to_app[1]);
    close(from_app[0]);
    close(from_app[1]);
    return -1;
  }

  if (pid == 0) {
    setsid();
    int devnull = open("/dev/null", O_RDWR);
    if (devnull >= 0) {
      dup2(devnull, 0);
      dup2(devnull, 1);
      dup2(devnull, 2);
    }
    if (dup2(child_in, 3) < 0 || dup2(child_out, 4) < 0) {
      _exit(126);
    }
    close_range(5, ~0U, 0);
    execvp("flatpak", argv);
    _exit(127);
  }

  free(extra_copy);
  close(child_in);
  close(child_out);
  close(to_app[0]);
  close(from_app[1]);

  g_tx_fd = to_app[1];
  g_rx_fd = from_app[0];
  g_app_pid = pid;

  fcntl(g_tx_fd, F_SETFD, FD_CLOEXEC);
  fcntl(g_rx_fd, F_SETFD, FD_CLOEXEC);

  int flags = fcntl(g_rx_fd, F_GETFL, 0);
  if (flags >= 0) {
    fcntl(g_rx_fd, F_SETFL, flags | O_NONBLOCK);
  }

  return (int32_t)pid;
}

int32_t bw_chan_send(const uint8_t* data, size_t len) {
  if (g_tx_fd < 0) {
    return -1;
  }
  size_t sent = 0;
  while (sent < len) {
    ssize_t n = send(g_tx_fd, data + sent, len - sent, MSG_NOSIGNAL);
    if (n < 0) {
      if (errno == EINTR) continue;
      return -1;
    }
    if (n == 0) return -1;
    sent += (size_t)n;
  }
  uint8_t nul = 0;
  while (1) {
    ssize_t n = send(g_tx_fd, &nul, 1, MSG_NOSIGNAL);
    if (n == 1) break;
    if (n < 0 && errno == EINTR) continue;
    return -1;
  }
  return 0;
}

/*
 * Non-blocking read from the Bitwarden CDP socketpair.
 * Returns: >0 bytes read, 0 if no data ready yet (EAGAIN), -1 on EOF, -2 on error.
 */
int32_t bw_chan_recv(uint8_t* buf, size_t cap) {
  if (g_rx_fd < 0 || buf == NULL || cap == 0) {
    return -2;
  }
  ssize_t n = recv(g_rx_fd, buf, cap, MSG_DONTWAIT);
  if (n > 0) {
    return (int32_t)n;
  }
  if (n == 0) {
    return -1;
  }
  if (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) {
    return 0;
  }
  return -2;
}

int32_t bw_app_alive(void) {
  if (g_app_pid <= 0) {
    return 0;
  }
  int status = 0;
  pid_t r = waitpid(g_app_pid, &status, WNOHANG);
  if (r == 0) {
    return 1;
  }
  if (r == g_app_pid || (r < 0 && errno == ECHILD)) {
    g_app_pid = -1;
    return 0;
  }
  return 0;
}

/*
 * Replaces the current process image (wiping all UI/TS/password memory)
 * with the same binary in `--hold <rx_fd> <tx_fd>` mode, keeping the
 * socketpair open until Bitwarden exits.
 */
int32_t bw_hand_over(void) {
  if (g_rx_fd < 0 || g_tx_fd < 0 || bw_app_alive() != 1) {
    return -1;
  }
  char exe_path[PATH_MAX];
  ssize_t n = readlink("/proc/self/exe", exe_path, sizeof(exe_path) - 1);
  if (n <= 0) {
    return -1;
  }
  exe_path[n] = '\0';

  /* Allow the holder image to inherit both ends of the control channel. */
  fcntl(g_rx_fd, F_SETFD, 0);
  fcntl(g_tx_fd, F_SETFD, 0);

  /* Switch rx back to blocking mode so the holder sleeps at 0% CPU. */
  int flags = fcntl(g_rx_fd, F_GETFL, 0);
  if (flags >= 0) {
    fcntl(g_rx_fd, F_SETFL, flags & ~O_NONBLOCK);
  }

  int devnull = open("/dev/null", O_RDWR);
  if (devnull >= 0) {
    dup2(devnull, 0);
    dup2(devnull, 1);
    dup2(devnull, 2);
    if (devnull > 2) close(devnull);
  }

  char rx_arg[32];
  char tx_arg[32];
  snprintf(rx_arg, sizeof(rx_arg), "%d", g_rx_fd);
  snprintf(tx_arg, sizeof(tx_arg), "%d", g_tx_fd);

  execl(exe_path, "bitwarden-unlock-holder", "--hold", rx_arg, tx_arg, (char*)NULL);
  return -1;
}

void bw_hold_forever(int32_t rx_fd, int32_t tx_fd) {
  bw_harden();
  int devnull = open("/dev/null", O_RDWR);
  if (devnull >= 0) {
    dup2(devnull, 0);
    dup2(devnull, 1);
    dup2(devnull, 2);
    if (devnull > 2) close(devnull);
  }

  uint8_t buf[4096];
  while (1) {
    ssize_t n = read(rx_fd, buf, sizeof(buf));
    if (n > 0) continue;
    if (n < 0 && errno == EINTR) continue;
    break;
  }
  if (rx_fd >= 0) close(rx_fd);
  if (tx_fd >= 0) close(tx_fd);
  _exit(0);
}
