#include <QApplication>
#include <QByteArray>
#include <QCheckBox>
#include <QCloseEvent>
#include <QComboBox>
#include <QFrame>
#include <QGroupBox>
#include <QHBoxLayout>
#include <QIcon>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QKeyEvent>
#include <QLabel>
#include <QLineEdit>
#include <QProgressBar>
#include <QPushButton>
#include <QScrollArea>
#include <QStyle>
#include <QTabWidget>
#include <QToolButton>
#include <QVBoxLayout>
#include <QWidget>

#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <strings.h>
#include <vector>

namespace {

static int s_argc = 1;
static char s_arg0[] = "bitwarden-unlock-both";
static char* s_argv[] = { s_arg0, nullptr };

static QString jstr(const QJsonObject& o, const char* key) {
  return o.value(QString::fromLatin1(key)).toString();
}

static void clear_layout(QLayout* layout) {
  if (!layout) return;
  while (QLayoutItem* item = layout->takeAt(0)) {
    if (QWidget* w = item->widget()) {
      w->hide();
      w->setParent(nullptr);
      delete w;
    }
    if (QLayout* child = item->layout()) {
      clear_layout(child);
    }
    delete item;
  }
}

struct AccountCheckbox {
  QString email;
  QCheckBox* box;
};

class UnlockWindow : public QWidget {
 public:
  std::deque<QByteArray> events;
  bool closed = false;
  bool busy = false;
  bool done_mode = false;

  QTabWidget* tabs = nullptr;

  // Unlock tab widgets
  QLabel* header_title = nullptr;
  QLabel* header_subtitle = nullptr;
  QLineEdit* password_edit = nullptr;
  QToolButton* toggle_pw_btn = nullptr;
  QLabel* banner_label = nullptr;
  QProgressBar* progress_bar = nullptr;
  QVBoxLayout* status_rows_layout = nullptr;
  QLabel* countdown_label = nullptr;
  QPushButton* stay_open_btn = nullptr;
  QPushButton* unlock_btn = nullptr;
  QPushButton* cancel_btn = nullptr;

  // Settings tab widgets
  QComboBox* primary_combo = nullptr;
  QVBoxLayout* also_open_layout = nullptr;
  std::vector<AccountCheckbox> also_open_boxes;
  QLineEdit* add_account_edit = nullptr;
  QPushButton* add_account_btn = nullptr;
  QCheckBox* ext_checkbox = nullptr;
  QLineEdit* ports_edit = nullptr;
  QVBoxLayout* browsers_layout = nullptr;
  QPushButton* refresh_browsers_btn = nullptr;
  QLabel* config_path_label = nullptr;
  QLabel* save_feedback_label = nullptr;
  QPushButton* save_btn = nullptr;

  // Labels supplied from TypeScript (zero hardcoded UI strings in C++)
  Qt::Alignment text_align = Qt::AlignAbsolute | Qt::AlignLeft | Qt::AlignVCenter;
  QString lbl_unlock_btn;
  QString lbl_unlocking_btn;
  QString lbl_close_btn;
  QString lbl_cancel_btn;

  // Track known account display labels for rebuilding checkboxes
  struct KnownAccount {
    QString email;
    QString name;
  };
  std::vector<KnownAccount> known_accounts;

  explicit UnlockWindow(bool start_settings, const QJsonObject& init) {
    const bool is_rtl = init.value("rtl").toBool(false);
    text_align = is_rtl
        ? (Qt::AlignAbsolute | Qt::AlignRight | Qt::AlignVCenter)
        : (Qt::AlignAbsolute | Qt::AlignLeft | Qt::AlignVCenter);
    const QJsonObject labels = init.value("labels").toObject();
    lbl_unlock_btn = jstr(labels, "unlockButton");
    lbl_unlocking_btn = jstr(labels, "unlockingButton");
    lbl_close_btn = jstr(labels, "closeButton");
    lbl_cancel_btn = jstr(labels, "cancelButton");

    setWindowTitle(jstr(labels, "windowTitle"));
    QIcon app_icon = QIcon::fromTheme("bitwarden-unlock-both");
    if (app_icon.isNull()) {
      app_icon = QIcon("/usr/share/icons/hicolor/scalable/apps/bitwarden-unlock-both.svg");
    }
    if (app_icon.isNull()) {
      app_icon = QIcon("/usr/share/icons/hicolor/128x128/apps/bitwarden-unlock-both.png");
    }
    if (app_icon.isNull()) {
      app_icon = QIcon::fromTheme("dialog-password");
    }
    if (!app_icon.isNull()) {
      setWindowIcon(app_icon);
    }
    setMinimumWidth(520);
    resize(560, 620);

    auto* root = new QVBoxLayout(this);
    root->setContentsMargins(14, 14, 14, 14);
    root->setSpacing(10);

    tabs = new QTabWidget(this);
    root->addWidget(tabs);

    // ==================== TAB 0: UNLOCK ====================
    auto* unlock_tab = new QWidget(tabs);
    auto* ul = new QVBoxLayout(unlock_tab);
    ul->setContentsMargins(14, 14, 14, 14);
    ul->setSpacing(12);

    auto* head_row = new QHBoxLayout();
    head_row->setSpacing(10);
    if (!app_icon.isNull()) {
      auto* icon_lbl = new QLabel(unlock_tab);
      icon_lbl->setPixmap(app_icon.pixmap(36, 36));
      icon_lbl->setFixedSize(40, 40);
      head_row->addWidget(icon_lbl, 0, Qt::AlignTop);
    }

    auto* head_text = new QVBoxLayout();
    head_text->setSpacing(2);
    header_title = new QLabel(jstr(labels, "unlockHeading"), unlock_tab);
    header_title->setAlignment(text_align);
    QFont title_font = header_title->font();
    title_font.setPointSize(title_font.pointSize() + 3);
    title_font.setBold(true);
    header_title->setFont(title_font);
    header_subtitle = new QLabel(unlock_tab);
    header_subtitle->setAlignment(text_align);
    header_subtitle->setWordWrap(true);
    header_subtitle->setStyleSheet("color: palette(placeholder-text);");
    head_text->addWidget(header_title);
    head_text->addWidget(header_subtitle);
    head_row->addLayout(head_text, 1);
    ul->addLayout(head_row);

    auto* pw_label = new QLabel(jstr(labels, "passwordLabel"), unlock_tab);
    ul->addWidget(pw_label);

    auto* pw_row = new QHBoxLayout();
    pw_row->setSpacing(6);
    password_edit = new QLineEdit(unlock_tab);
    password_edit->setEchoMode(QLineEdit::Password);
    password_edit->setPlaceholderText(jstr(labels, "passwordPlaceholder"));
    password_edit->setMinimumHeight(34);
    pw_row->addWidget(password_edit, 1);

    toggle_pw_btn = new QToolButton(unlock_tab);
    toggle_pw_btn->setCheckable(true);
    toggle_pw_btn->setToolTip(jstr(labels, "togglePasswordTooltip"));
    toggle_pw_btn->setIcon(QIcon::fromTheme("view-visible", QIcon::fromTheme("password-show-on")));
    if (toggle_pw_btn->icon().isNull()) {
      toggle_pw_btn->setText("👁");
    }
    toggle_pw_btn->setFixedSize(34, 34);
    QObject::connect(toggle_pw_btn, &QToolButton::toggled, this, [this](bool checked) {
      password_edit->setEchoMode(checked ? QLineEdit::Normal : QLineEdit::Password);
    });
    pw_row->addWidget(toggle_pw_btn);
    ul->addLayout(pw_row);

    banner_label = new QLabel(unlock_tab);
    banner_label->setWordWrap(true);
    banner_label->setVisible(false);
    banner_label->setTextInteractionFlags(Qt::TextSelectableByMouse);
    ul->addWidget(banner_label);

    progress_bar = new QProgressBar(unlock_tab);
    progress_bar->setRange(0, 0);
    progress_bar->setTextVisible(false);
    progress_bar->setFixedHeight(6);
    progress_bar->setVisible(false);
    ul->addWidget(progress_bar);

    auto* status_scroll = new QScrollArea(unlock_tab);
    status_scroll->setWidgetResizable(true);
    status_scroll->setFrameShape(QFrame::StyledPanel);
    auto* status_host = new QWidget(status_scroll);
    status_rows_layout = new QVBoxLayout(status_host);
    status_rows_layout->setContentsMargins(10, 8, 10, 8);
    status_rows_layout->setSpacing(6);
    status_rows_layout->addStretch(1);
    status_scroll->setWidget(status_host);
    ul->addWidget(status_scroll, 1);

    auto* footer = new QHBoxLayout();
    footer->setSpacing(8);
    countdown_label = new QLabel(unlock_tab);
    countdown_label->setVisible(false);
    footer->addWidget(countdown_label, 1);

    stay_open_btn = new QPushButton(jstr(labels, "stayOpenButton"), unlock_tab);
    stay_open_btn->setVisible(false);
    QObject::connect(stay_open_btn, &QPushButton::clicked, this, [this]() {
      enqueue_simple("stay_open");
    });
    footer->addWidget(stay_open_btn);

    cancel_btn = new QPushButton(lbl_cancel_btn, unlock_tab);
    QObject::connect(cancel_btn, &QPushButton::clicked, this, [this]() {
      if (busy) return;
      enqueue_simple("cancel");
      close();
    });
    footer->addWidget(cancel_btn);

    unlock_btn = new QPushButton(lbl_unlock_btn, unlock_tab);
    unlock_btn->setDefault(true);
    unlock_btn->setAutoDefault(true);
    QObject::connect(unlock_btn, &QPushButton::clicked, this, [this]() {
      if (busy) return;
      if (done_mode) {
        enqueue_simple("close_requested");
        close();
        return;
      }
      enqueue_simple("unlock");
    });
    footer->addWidget(unlock_btn);
    ul->addLayout(footer);

    QObject::connect(password_edit, &QLineEdit::returnPressed, this, [this]() {
      if (!busy && !done_mode) {
        enqueue_simple("unlock");
      }
    });

    tabs->addTab(unlock_tab, jstr(labels, "tabUnlock"));

    // ==================== TAB 1: SETTINGS ====================
    auto* settings_tab = new QWidget(tabs);
    auto* settings_outer = new QVBoxLayout(settings_tab);
    settings_outer->setContentsMargins(0, 0, 0, 0);
    settings_outer->setSpacing(0);

    auto* settings_scroll = new QScrollArea(settings_tab);
    settings_scroll->setWidgetResizable(true);
    settings_scroll->setFrameShape(QFrame::NoFrame);
    auto* settings_host = new QWidget(settings_scroll);
    auto* sl = new QVBoxLayout(settings_host);
    sl->setContentsMargins(14, 14, 14, 10);
    sl->setSpacing(12);

    // Group 1: Accounts
    auto* acct_group = new QGroupBox(jstr(labels, "settingsAccountsGroup"), settings_host);
    auto* agl = new QVBoxLayout(acct_group);
    agl->setSpacing(8);

    auto* prim_lbl = new QLabel(jstr(labels, "settingsPrimaryLabel"), acct_group);
    agl->addWidget(prim_lbl);

    primary_combo = new QComboBox(acct_group);
    primary_combo->setEditable(true);
    primary_combo->setLayoutDirection(Qt::LeftToRight);
    agl->addWidget(primary_combo);

    auto* also_lbl = new QLabel(jstr(labels, "settingsAlsoOpenLabel"), acct_group);
    agl->addWidget(also_lbl);

    also_open_layout = new QVBoxLayout();
    also_open_layout->setSpacing(4);
    agl->addLayout(also_open_layout);

    auto* add_row = new QHBoxLayout();
    add_row->setSpacing(6);
    add_account_edit = new QLineEdit(acct_group);
    add_account_edit->setLayoutDirection(Qt::LeftToRight);
    add_account_edit->setPlaceholderText(jstr(labels, "settingsAddAccountPlaceholder"));
    add_row->addWidget(add_account_edit, 1);

    add_account_btn = new QPushButton(jstr(labels, "settingsAddAccountButton"), acct_group);
    QObject::connect(add_account_btn, &QPushButton::clicked, this, [this]() {
      add_manual_account();
    });
    QObject::connect(add_account_edit, &QLineEdit::returnPressed, this, [this]() {
      add_manual_account();
    });
    add_row->addWidget(add_account_btn);
    agl->addLayout(add_row);
    sl->addWidget(acct_group);

    QObject::connect(primary_combo, &QComboBox::currentTextChanged, this, [this](const QString& txt) {
      update_also_open_disabled_for_primary(txt.trimmed());
    });

    // Group 2: Browser Extensions
    auto* ext_group = new QGroupBox(jstr(labels, "settingsBrowsersGroup"), settings_host);
    auto* egl = new QVBoxLayout(ext_group);
    egl->setSpacing(8);

    ext_checkbox = new QCheckBox(jstr(labels, "settingsBrowserExtensionsCheck"), ext_group);
    egl->addWidget(ext_checkbox);

    auto* ports_row = new QHBoxLayout();
    ports_row->setSpacing(8);
    auto* ports_lbl = new QLabel(jstr(labels, "settingsPortsLabel"), ext_group);
    ports_edit = new QLineEdit(ext_group);
    ports_edit->setLayoutDirection(Qt::LeftToRight);
    ports_edit->setPlaceholderText(jstr(labels, "settingsPortsPlaceholder"));
    ports_row->addWidget(ports_lbl);
    ports_row->addWidget(ports_edit, 1);
    egl->addLayout(ports_row);

    auto* sec_note = new QLabel(jstr(labels, "settingsSecurityNote"), ext_group);
    sec_note->setWordWrap(true);
    sec_note->setStyleSheet("color: palette(placeholder-text); font-size: 11px;");
    egl->addWidget(sec_note);

    auto* br_head = new QHBoxLayout();
    auto* br_title = new QLabel(jstr(labels, "settingsOpenBrowsersLabel"), ext_group);
    QFont br_font = br_title->font();
    br_font.setBold(true);
    br_title->setFont(br_font);
    br_head->addWidget(br_title, 1);
    refresh_browsers_btn = new QPushButton(jstr(labels, "refreshButton"), ext_group);
    QObject::connect(refresh_browsers_btn, &QPushButton::clicked, this, [this]() {
      enqueue_simple("refresh_browsers");
    });
    br_head->addWidget(refresh_browsers_btn);
    egl->addLayout(br_head);

    browsers_layout = new QVBoxLayout();
    browsers_layout->setSpacing(4);
    egl->addLayout(browsers_layout);

    sl->addWidget(ext_group);
    sl->addStretch(1);

    settings_scroll->setWidget(settings_host);
    settings_outer->addWidget(settings_scroll, 1);

    // Pinned Settings footer (always visible without scrolling)
    auto* footer_frame = new QFrame(settings_tab);
    footer_frame->setFrameShape(QFrame::HLine);
    footer_frame->setFrameShadow(QFrame::Sunken);
    settings_outer->addWidget(footer_frame);

    auto* settings_footer = new QVBoxLayout();
    settings_footer->setContentsMargins(14, 8, 14, 12);
    settings_footer->setSpacing(6);

    config_path_label = new QLabel(settings_tab);
    config_path_label->setAlignment(text_align);
    config_path_label->setStyleSheet("color: palette(placeholder-text); font-size: 11px;");
    config_path_label->setTextInteractionFlags(Qt::TextSelectableByMouse);
    settings_footer->addWidget(config_path_label);

    auto* save_row = new QHBoxLayout();
    save_feedback_label = new QLabel(settings_tab);
    save_feedback_label->setAlignment(text_align);
    save_feedback_label->setWordWrap(true);
    save_row->addWidget(save_feedback_label, 1);

    save_btn = new QPushButton(jstr(labels, "saveSettingsButton"), settings_tab);
    QObject::connect(save_btn, &QPushButton::clicked, this, [this]() {
      emit_save_config();
    });
    save_row->addWidget(save_btn);
    settings_footer->addLayout(save_row);
    settings_outer->addLayout(settings_footer);

    tabs->addTab(settings_tab, jstr(labels, "tabSettings"));

    tabs->setCurrentIndex(start_settings ? 1 : 0);
    if (!start_settings) {
      password_edit->setFocus();
    }
  }

  void wipe_password_field() {
    if (!password_edit) return;
    QString s = password_edit->text();
    s.fill(QChar(0));
    password_edit->clear();
    if (toggle_pw_btn && toggle_pw_btn->isChecked()) {
      toggle_pw_btn->setChecked(false);
    }
  }

  void apply_state(const QJsonObject& st) {
    if (st.contains("subtitle")) {
      header_subtitle->setText(jstr(st, "subtitle"));
    }
    if (st.contains("busy")) {
      busy = st.value("busy").toBool();
      progress_bar->setVisible(busy);
      password_edit->setEnabled(!busy && !done_mode);
      toggle_pw_btn->setEnabled(!busy && !done_mode);
      cancel_btn->setEnabled(!busy);
      unlock_btn->setEnabled(!busy);
      if (busy) {
        unlock_btn->setText(lbl_unlocking_btn);
      }
    }
    if (st.contains("doneMode")) {
      done_mode = st.value("doneMode").toBool();
      password_edit->setEnabled(!busy && !done_mode);
      toggle_pw_btn->setEnabled(!busy && !done_mode);
      if (!busy) {
        unlock_btn->setText(done_mode ? lbl_close_btn : lbl_unlock_btn);
      }
      cancel_btn->setVisible(!done_mode);
    }
    if (st.value("focusPassword").toBool(false)) {
      password_edit->setFocus();
      password_edit->selectAll();
    }
    if (st.value("clearPassword").toBool(false)) {
      wipe_password_field();
    }
    if (st.contains("bannerText")) {
      QString text = jstr(st, "bannerText");
      QString kind = jstr(st, "bannerKind");
      if (text.isEmpty()) {
        banner_label->setVisible(false);
      } else {
        banner_label->setText(text);
        if (kind == "error") {
          banner_label->setStyleSheet(
              "padding: 8px 10px; border-radius: 6px; "
              "border: 1px solid rgba(220, 60, 60, 0.6); "
              "background: rgba(220, 60, 60, 0.14);");
        } else if (kind == "warn") {
          banner_label->setStyleSheet(
              "padding: 8px 10px; border-radius: 6px; "
              "border: 1px solid rgba(220, 155, 30, 0.6); "
              "background: rgba(220, 155, 30, 0.14);");
        } else if (kind == "info") {
          banner_label->setStyleSheet(
              "padding: 8px 10px; border-radius: 6px; "
              "border: 1px solid rgba(66, 153, 225, 0.6); "
              "background: rgba(66, 153, 225, 0.14);");
        } else {
          banner_label->setStyleSheet(
              "padding: 8px 10px; border-radius: 6px; "
              "border: 1px solid rgba(50, 175, 95, 0.6); "
              "background: rgba(50, 175, 95, 0.14);");
        }
        banner_label->setVisible(true);
      }
    }
    if (st.contains("countdownText")) {
      QString cd = jstr(st, "countdownText");
      countdown_label->setText(cd);
      countdown_label->setVisible(!cd.isEmpty());
      stay_open_btn->setVisible(!cd.isEmpty());
    }
    if (st.contains("rows")) {
      clear_layout(status_rows_layout);
      const QJsonArray rows = st.value("rows").toArray();
      for (const QJsonValue& rv : rows) {
        const QJsonObject ro = rv.toObject();
        auto* row_w = new QWidget();
        auto* rl = new QHBoxLayout(row_w);
        rl->setContentsMargins(2, 2, 2, 2);
        rl->setSpacing(8);

        QString kind = jstr(ro, "kind");
        auto* badge = new QLabel(jstr(ro, "icon"), row_w);
        badge->setFixedWidth(22);
        badge->setAlignment(Qt::AlignCenter);
        if (kind == "ok") {
          badge->setStyleSheet("color: #2ecc71; font-weight: bold;");
        } else if (kind == "error") {
          badge->setStyleSheet("color: #e74c3c; font-weight: bold;");
        } else if (kind == "warn") {
          badge->setStyleSheet("color: #f39c12; font-weight: bold;");
        }
        rl->addWidget(badge, 0, Qt::AlignTop);

        auto* col = new QVBoxLayout();
        col->setContentsMargins(0, 0, 0, 0);
        col->setSpacing(1);
        auto* title = new QLabel(jstr(ro, "title"), row_w);
        title->setAlignment(text_align);
        title->setWordWrap(true);
        title->setTextInteractionFlags(Qt::TextSelectableByMouse);
        col->addWidget(title);

        QString detail = jstr(ro, "detail");
        if (!detail.isEmpty()) {
          auto* det = new QLabel(detail, row_w);
          det->setAlignment(text_align);
          det->setWordWrap(true);
          det->setStyleSheet("color: palette(placeholder-text); font-size: 11px;");
          det->setTextInteractionFlags(Qt::TextSelectableByMouse);
          col->addWidget(det);
        }
        rl->addLayout(col, 1);
        status_rows_layout->addWidget(row_w);
      }
      status_rows_layout->addStretch(1);
    }
    if (st.contains("settings")) {
      apply_settings_panel(st.value("settings").toObject());
    }
    if (st.contains("browsers")) {
      apply_browsers_panel(st.value("browsers").toArray());
    }
    if (st.contains("saveFeedback")) {
      QString fb = jstr(st, "saveFeedback");
      QString kind = jstr(st, "saveFeedbackKind");
      save_feedback_label->setText(fb);
      if (kind == "error") {
        save_feedback_label->setStyleSheet("color: #e74c3c;");
      } else if (kind == "ok") {
        save_feedback_label->setStyleSheet("color: #2ecc71;");
      } else {
        save_feedback_label->setStyleSheet("");
      }
    }
    if (st.contains("configPath")) {
      config_path_label->setText(jstr(st, "configPath"));
    }
  }

  void apply_settings_panel(const QJsonObject& cfg) {
    known_accounts.clear();
    const QJsonArray discovered = cfg.value("discoveredAccounts").toArray();
    for (const QJsonValue& v : discovered) {
      const QJsonObject o = v.toObject();
      QString email = jstr(o, "email").trimmed();
      if (!email.isEmpty()) {
        known_accounts.push_back({email, jstr(o, "name").trimmed()});
      }
    }

    QString primary = jstr(cfg, "primary").trimmed();
    QStringList also_open;
    for (const QJsonValue& v : cfg.value("alsoOpen").toArray()) {
      QString e = v.toString().trimmed();
      if (!e.isEmpty()) also_open.push_back(e);
    }

    auto has_known = [this](const QString& email) {
      for (const auto& a : known_accounts) {
        if (a.email.compare(email, Qt::CaseInsensitive) == 0) return true;
      }
      return false;
    };
    if (!primary.isEmpty() && !has_known(primary)) {
      known_accounts.push_back({primary, ""});
    }
    for (const QString& e : also_open) {
      if (!has_known(e)) {
        known_accounts.push_back({e, ""});
      }
    }

    primary_combo->blockSignals(true);
    primary_combo->clear();
    for (const auto& a : known_accounts) {
      primary_combo->addItem(a.email);
    }
    primary_combo->setCurrentText(primary);
    primary_combo->blockSignals(false);

    rebuild_also_open_boxes(also_open, primary);

    ext_checkbox->setChecked(cfg.value("browserExtensions").toBool(true));
    ports_edit->setText(jstr(cfg, "browserPortsText"));
  }

  void rebuild_also_open_boxes(const QStringList& selected, const QString& primary) {
    clear_layout(also_open_layout);
    also_open_boxes.clear();

    for (const auto& a : known_accounts) {
      QString label = a.name.isEmpty() ? a.email : (a.email + " (" + a.name + ")");
      auto* cb = new QCheckBox(label);
      bool is_selected = false;
      for (const QString& s : selected) {
        if (s.compare(a.email, Qt::CaseInsensitive) == 0) {
          is_selected = true;
          break;
        }
      }
      cb->setChecked(is_selected);
      also_open_layout->addWidget(cb);
      also_open_boxes.push_back({a.email, cb});
    }
    update_also_open_disabled_for_primary(primary);
  }

  void update_also_open_disabled_for_primary(const QString& primary) {
    for (auto& item : also_open_boxes) {
      bool is_primary = !primary.isEmpty() && item.email.compare(primary, Qt::CaseInsensitive) == 0;
      item.box->setEnabled(!is_primary);
      if (is_primary) {
        item.box->setChecked(false);
      }
    }
  }

  void add_manual_account() {
    QString email = add_account_edit->text().trimmed();
    if (email.isEmpty()) return;
    add_account_edit->clear();

    for (auto& item : also_open_boxes) {
      if (item.email.compare(email, Qt::CaseInsensitive) == 0) {
        if (item.box->isEnabled()) item.box->setChecked(true);
        return;
      }
    }
    known_accounts.push_back({email, ""});
    if (primary_combo->findText(email, Qt::MatchFixedString) < 0) {
      primary_combo->addItem(email);
    }
    auto* cb = new QCheckBox(email);
    cb->setChecked(true);
    also_open_layout->addWidget(cb);
    also_open_boxes.push_back({email, cb});
    update_also_open_disabled_for_primary(primary_combo->currentText().trimmed());
  }

  void apply_browsers_panel(const QJsonArray& arr) {
    clear_layout(browsers_layout);
    for (const QJsonValue& v : arr) {
      const QJsonObject o = v.toObject();
      auto* lbl = new QLabel(jstr(o, "text"));
      lbl->setAlignment(text_align);
      lbl->setWordWrap(true);
      QString kind = jstr(o, "kind");
      if (kind == "warn") {
        lbl->setStyleSheet("color: #f39c12;");
      } else if (kind == "muted") {
        lbl->setStyleSheet("color: palette(placeholder-text);");
      }
      browsers_layout->addWidget(lbl);
    }
  }

  void emit_save_config() {
    QJsonObject ev;
    ev.insert("type", "save_config");
    ev.insert("primary", primary_combo->currentText().trimmed());
    QJsonArray also;
    for (const auto& item : also_open_boxes) {
      if (item.box->isEnabled() && item.box->isChecked()) {
        also.append(item.email);
      }
    }
    ev.insert("alsoOpen", also);
    ev.insert("browserExtensions", ext_checkbox->isChecked());
    ev.insert("browserPortsText", ports_edit->text().trimmed());
    events.push_back(QJsonDocument(ev).toJson(QJsonDocument::Compact));
  }

  void enqueue_simple(const char* type) {
    QJsonObject ev;
    ev.insert("type", QString::fromLatin1(type));
    events.push_back(QJsonDocument(ev).toJson(QJsonDocument::Compact));
  }

 protected:
  void closeEvent(QCloseEvent* e) override {
    wipe_password_field();
    closed = true;
    enqueue_simple("closed");
    QWidget::closeEvent(e);
  }

  void keyPressEvent(QKeyEvent* e) override {
    if (e->key() == Qt::Key_Escape) {
      if (!busy) {
        enqueue_simple("cancel");
        close();
      }
      e->accept();
      return;
    }
    QWidget::keyPressEvent(e);
  }
};

static QApplication* s_app = nullptr;
static UnlockWindow* s_win = nullptr;

}  // namespace

extern "C" {

int32_t ui_init(uint8_t start_settings, const uint8_t* init_json, size_t init_len) {
  if (s_app != nullptr) {
    return 0;
  }
  QJsonParseError err;
  QByteArray raw(reinterpret_cast<const char*>(init_json), static_cast<qsizetype>(init_len));
  QJsonDocument doc = QJsonDocument::fromJson(raw, &err);
  if (err.error != QJsonParseError::NoError || !doc.isObject()) {
    return -1;
  }

  // Disable AT-SPI accessibility bridge for this password-entry process so
  // Qt never emits per-keystroke accessibility logs or exposes the input field.
  setenv("QT_ACCESSIBILITY", "0", 1);

  const bool is_rtl = doc.object().value("rtl").toBool(false);
  s_app = new QApplication(s_argc, s_argv);
  s_app->setLayoutDirection(is_rtl ? Qt::RightToLeft : Qt::LeftToRight);
  s_app->setApplicationName("bitwarden-unlock-both");
  s_app->setDesktopFileName("bitwarden-unlock-both");

  s_win = new UnlockWindow(start_settings != 0, doc.object());
  s_win->show();
  s_win->raise();
  s_win->activateWindow();
  if (!start_settings && s_win->password_edit) {
    s_win->password_edit->setFocus(Qt::ActiveWindowFocusReason);
  }
  s_app->processEvents(QEventLoop::AllEvents, 20);
  return 0;
}

int32_t ui_pump(uint8_t* out, size_t cap) {
  if (!s_app || !s_win) {
    return -1;
  }
  s_app->processEvents(QEventLoop::AllEvents, 10);
  if (!s_win->events.empty()) {
    QByteArray ev = std::move(s_win->events.front());
    s_win->events.pop_front();
    size_t n = static_cast<size_t>(ev.size());
    if (n > cap) {
      return -2;
    }
    if (n > 0) {
      std::memcpy(out, ev.constData(), n);
    }
    return static_cast<int32_t>(n);
  }
  if (s_win->closed) {
    return -1;
  }
  return 0;
}

int32_t ui_take_password(uint8_t* out, size_t cap) {
  if (!s_win || !s_win->password_edit || out == nullptr || cap == 0) {
    return -1;
  }
  QString s = s_win->password_edit->text();
  QByteArray utf8 = s.toUtf8();
  size_t n = static_cast<size_t>(utf8.size());
  int32_t rc = -2;
  if (n <= cap) {
    if (n > 0) {
      std::memcpy(out, utf8.constData(), n);
    }
    rc = static_cast<int32_t>(n);
  }
  if (!utf8.isEmpty()) {
    explicit_bzero(utf8.data(), static_cast<size_t>(utf8.size()));
  }
  s.fill(QChar(0));
  s_win->password_edit->clear();
  return rc;
}

int32_t ui_set_state(const uint8_t* state_json, size_t state_len) {
  if (!s_win || !s_app) {
    return -1;
  }
  QJsonParseError err;
  QByteArray raw(reinterpret_cast<const char*>(state_json), static_cast<qsizetype>(state_len));
  QJsonDocument doc = QJsonDocument::fromJson(raw, &err);
  if (err.error != QJsonParseError::NoError || !doc.isObject()) {
    return -1;
  }
  s_win->apply_state(doc.object());
  s_app->processEvents(QEventLoop::AllEvents, 10);
  return 0;
}

void ui_close(void) {
  if (s_win) {
    s_win->wipe_password_field();
    s_win->close();
    delete s_win;
    s_win = nullptr;
  }
  if (s_app) {
    s_app->processEvents(QEventLoop::AllEvents, 10);
    delete s_app;
    s_app = nullptr;
  }
}

}  // extern "C"
