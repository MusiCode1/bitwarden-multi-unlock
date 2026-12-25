#if defined(__APPLE__)
#define __STDC_WANT_LIB_EXT1__ 1
#include <mach-o/dyld.h>
#include <sys/ptrace.h>
#include <sys/types.h>
#else
#define _GNU_SOURCE
#include <sys/prctl.h>
#endif

#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

#ifdef MSG_NOSIGNAL
#define BW_SEND_FLAGS MSG_NOSIGNAL
#else
#define BW_SEND_FLAGS 0
#endif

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
#if defined(__APPLE__)
  int r2 = ptrace(PT_DENY_ATTACH, 0, 0, 0);
#else
  int r2 = prctl(PR_SET_DUMPABLE, 0, 0, 0, 0);
#endif
  signal(SIGPIPE, SIG_IGN);
  return (r1 == 0 && r2 == 0) ? 0 : -1;
}

void bw_zero_bytes(uint8_t* ptr, size_t len) {
  if (ptr != NULL && len > 0) {
#if defined(__APPLE__)
    (void)memset_s(ptr, len, 0, len);
#else
    explicit_bzero(ptr, len);
#endif
  }
}

/*
 * Spawns Bitwarden Desktop (any Linux source or macOS Bitwarden.app) using
 * a NUL-delimited argv vector (`argv[0]` is passed to `execvp`) with private
 * UNIX socketpairs placed on fd 3 (app read) and fd 4 (app write).
 *
 * Using socketpair instead of pipe prevents other processes from reopening
 * the control channel via /proc/<pid>/fd.
 */
int32_t bw_spawn_app(const uint8_t* packed_argv, size_t packed_len) {
  close_if_open(&g_tx_fd);
  close_if_open(&g_rx_fd);
  g_app_pid = -1;

  if (packed_argv == NULL || packed_len == 0) {
    return -1;
  }

  /* Prepare argv before fork so the child stays strictly async-signal-safe. */
  char* argv_copy = (char*)malloc(packed_len + 1);
  if (argv_copy == NULL) {
    return -1;
  }
  memcpy(argv_copy, packed_argv, packed_len);
  argv_copy[packed_len] = '\0';

  char* argv[80];
  size_t argc = 0;
  size_t pos = 0;
  while (pos < packed_len && argc < 78) {
    if (argv_copy[pos] == '\0') {
      pos++;
      continue;
    }
    argv[argc++] = argv_copy + pos;
    while (pos < packed_len && argv_copy[pos] != '\0') {
      pos++;
    }
  }
  argv[argc] = NULL;

  if (argc == 0 || argv[0] == NULL || argv[0][0] == '\0') {
    free(argv_copy);
    return -1;
  }

  int to_app[2] = {-1, -1};
  int from_app[2] = {-1, -1};
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, to_app) != 0) {
    free(argv_copy);
    return -1;
  }
  if (socketpair(AF_UNIX, SOCK_STREAM, 0, from_app) != 0) {
    free(argv_copy);
    close(to_app[0]);
    close(to_app[1]);
    return -1;
  }

  /* Move child ends above fd 50 so dup2 to 3 and 4 never clobbers either one. */
  int child_in = fcntl(to_app[0], F_DUPFD, 50);
  int child_out = fcntl(from_app[1], F_DUPFD, 50);
  if (child_in < 0 || child_out < 0) {
    free(argv_copy);
    if (child_in >= 0) close(child_in);
    if (child_out >= 0) close(child_out);
    close(to_app[0]);
    close(to_app[1]);
    close(from_app[0]);
    close(from_app[1]);
    return -1;
  }

#if defined(__APPLE__)
  int max_fd = 4096;
  struct rlimit nofile;
  if (getrlimit(RLIMIT_NOFILE, &nofile) == 0 && nofile.rlim_cur != RLIM_INFINITY) {
    if (nofile.rlim_cur > 5 && nofile.rlim_cur <= 65536) {
      max_fd = (int)nofile.rlim_cur;
    } else if (nofile.rlim_cur > 65536) {
      max_fd = 65536;
    }
  }
#endif

  pid_t pid = fork();
  if (pid < 0) {
    free(argv_copy);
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
#if defined(__APPLE__)
    for (int fd = 5; fd < max_fd; fd++) {
      close(fd);
    }
#else
    close_range(5, ~0U, 0);
#endif
    execvp(argv[0], argv);
    _exit(127);
  }

  free(argv_copy);
  close(child_in);
  close(child_out);
  close(to_app[0]);
  close(from_app[1]);

  g_tx_fd = to_app[1];
  g_rx_fd = from_app[0];
  g_app_pid = pid;

  fcntl(g_tx_fd, F_SETFD, FD_CLOEXEC);
  fcntl(g_rx_fd, F_SETFD, FD_CLOEXEC);

#if defined(__APPLE__)
  int one = 1;
  (void)setsockopt(g_tx_fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof(one));
#endif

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
    ssize_t n = send(g_tx_fd, data + sent, len - sent, BW_SEND_FLAGS);
    if (n < 0) {
      if (errno == EINTR) continue;
      return -1;
    }
    if (n == 0) return -1;
    sent += (size_t)n;
  }
  uint8_t nul = 0;
  while (1) {
    ssize_t n = send(g_tx_fd, &nul, 1, BW_SEND_FLAGS);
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
#if defined(__APPLE__)
  uint32_t exe_size = (uint32_t)sizeof(exe_path);
  if (_NSGetExecutablePath(exe_path, &exe_size) != 0) {
    return -1;
  }
#else
  ssize_t n = readlink("/proc/self/exe", exe_path, sizeof(exe_path) - 1);
  if (n <= 0) {
    return -1;
  }
  exe_path[n] = '\0';
#endif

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
