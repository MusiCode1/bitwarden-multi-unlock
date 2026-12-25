#define __STDC_WANT_LIB_EXT1__ 1
#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>

#include <cstdint>
#include <cstring>
#include <deque>
#include <string>
#include <vector>

namespace {

static NSString* jstr(NSDictionary* dict, NSString* key) {
  id val = dict[key];
  if ([val isKindOfClass:[NSString class]]) {
    return (NSString*)val;
  }
  return @"";
}

static NSTextField* make_label(NSString* text, NSFont* font, NSColor* color, NSTextAlignment align) {
  NSTextField* lbl = [NSTextField labelWithString:text];
  lbl.font = font;
  lbl.textColor = color;
  lbl.alignment = align;
  lbl.lineBreakMode = NSLineBreakByWordWrapping;
  lbl.maximumNumberOfLines = 0;
  lbl.translatesAutoresizingMaskIntoConstraints = NO;
  return lbl;
}

static NSString* json_encode(NSDictionary* obj) {
  NSError* err = nil;
  NSData* data = [NSJSONSerialization dataWithJSONObject:obj options:0 error:&err];
  if (!data || err) return @"{}";
  return [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
}

struct KnownAccount {
  NSString* email;
  NSString* name;
};

struct AccountCheckboxEntry {
  NSString* email;
  NSButton* button;
};

}  // namespace

@interface BwFlippedView : NSView
@end

@implementation BwFlippedView
- (BOOL)isFlipped {
  return YES;
}
@end

@interface BwUnlockController : NSObject <NSWindowDelegate, NSTextFieldDelegate> {
 @public
  std::deque<std::string> events;
  std::vector<KnownAccount> knownAccounts;
  std::vector<AccountCheckboxEntry> alsoOpenBoxes;
  bool closed;
  bool busy;
  bool doneMode;
  bool pwVisible;
  bool isRtl;
  NSTextAlignment textAlign;
}

@property(strong) NSWindow* window;
@property(strong) NSTabView* tabs;

@property(strong) NSTextField* headerTitle;
@property(strong) NSTextField* headerSubtitle;
@property(strong) NSSecureTextField* securePwField;
@property(strong) NSTextField* plainPwField;
@property(strong) NSButton* togglePwBtn;
@property(strong) NSView* bannerBox;
@property(strong) NSTextField* bannerLabel;
@property(strong) NSProgressIndicator* progressBar;
@property(strong) NSStackView* statusRowsStack;
@property(strong) NSTextField* countdownLabel;
@property(strong) NSButton* stayOpenBtn;
@property(strong) NSButton* unlockBtn;
@property(strong) NSButton* cancelBtn;

@property(strong) NSComboBox* primaryCombo;
@property(strong) NSStackView* alsoOpenStack;
@property(strong) NSTextField* addAccountField;
@property(strong) NSButton* addAccountBtn;
@property(strong) NSButton* extCheckbox;
@property(strong) NSTextField* portsField;
@property(strong) NSStackView* browsersStack;
@property(strong) NSButton* refreshBrowsersBtn;
@property(strong) NSTextField* configPathLabel;
@property(strong) NSTextField* saveFeedbackLabel;
@property(strong) NSButton* saveBtn;

@property(copy) NSString* lblUnlockBtn;
@property(copy) NSString* lblUnlockingBtn;
@property(copy) NSString* lblCloseBtn;
@property(copy) NSString* lblCancelBtn;

- (instancetype)initWithStartSettings:(BOOL)startSettings initDict:(NSDictionary*)init;
- (void)applyPatch:(NSDictionary*)patch;
- (void)clearPasswords;
- (NSString*)currentPassword;
- (void)closeWindow;
@end

@implementation BwUnlockController

- (void)pushEvent:(NSDictionary*)obj {
  NSString* encoded = json_encode(obj);
  const char* utf8 = encoded.UTF8String;
  if (utf8) {
    events.emplace_back(utf8);
  }
}

- (void)setupMenus:(NSString*)appTitle {
  NSMenu* mainMenu = [[NSMenu alloc] init];

  NSMenuItem* appMenuItem = [[NSMenuItem alloc] init];
  NSMenu* appMenu = [[NSMenu alloc] initWithTitle:appTitle];
  [appMenu addItemWithTitle:@"Quit" action:@selector(onCancelClicked:) keyEquivalent:@"q"];
  appMenu.itemArray.lastObject.target = self;
  appMenuItem.submenu = appMenu;
  [mainMenu addItem:appMenuItem];

  // Standard Edit menu enables Cmd+C / Cmd+V / Cmd+X / Cmd+A inside text fields.
  NSMenuItem* editMenuItem = [[NSMenuItem alloc] init];
  NSMenu* editMenu = [[NSMenu alloc] initWithTitle:@"Edit"];
  [editMenu addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
  [editMenu addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
  [editMenu addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
  [editMenu addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
  editMenuItem.submenu = editMenu;
  [mainMenu addItem:editMenuItem];

  [NSApp setMainMenu:mainMenu];
}

- (instancetype)initWithStartSettings:(BOOL)startSettings initDict:(NSDictionary*)init {
  self = [super init];
  if (!self) return nil;

  closed = false;
  busy = false;
  doneMode = false;
  pwVisible = false;
  isRtl = [init[@"rtl"] boolValue];
  textAlign = isRtl ? NSTextAlignmentRight : NSTextAlignmentLeft;

  NSDictionary* labels = [init[@"labels"] isKindOfClass:[NSDictionary class]]
                             ? (NSDictionary*)init[@"labels"]
                             : @{};
  self.lblUnlockBtn = jstr(labels, @"unlockButton");
  self.lblUnlockingBtn = jstr(labels, @"unlockingButton");
  self.lblCloseBtn = jstr(labels, @"closeButton");
  self.lblCancelBtn = jstr(labels, @"cancelButton");

  NSString* winTitle = jstr(labels, @"windowTitle");
  [self setupMenus:winTitle];

  NSRect frame = NSMakeRect(0, 0, 560, 540);
  NSWindowStyleMask style =
      NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable;
  self.window = [[NSWindow alloc] initWithContentRect:frame
                                            styleMask:style
                                              backing:NSBackingStoreBuffered
                                                defer:NO];
  self.window.title = winTitle;
  self.window.delegate = self;
  self.window.releasedWhenClosed = NO;

  NSUserInterfaceLayoutDirection dir =
      isRtl ? NSUserInterfaceLayoutDirectionRightToLeft : NSUserInterfaceLayoutDirectionLeftToRight;
  self.window.contentView.userInterfaceLayoutDirection = dir;

  self.tabs = [[NSTabView alloc] initWithFrame:NSZeroRect];
  self.tabs.translatesAutoresizingMaskIntoConstraints = NO;
  self.tabs.userInterfaceLayoutDirection = dir;
  [self.window.contentView addSubview:self.tabs];

  [NSLayoutConstraint activateConstraints:@[
    [self.tabs.topAnchor constraintEqualToAnchor:self.window.contentView.topAnchor constant:12],
    [self.tabs.leadingAnchor constraintEqualToAnchor:self.window.contentView.leadingAnchor
                                            constant:14],
    [self.tabs.trailingAnchor constraintEqualToAnchor:self.window.contentView.trailingAnchor
                                             constant:-14],
    [self.tabs.bottomAnchor constraintEqualToAnchor:self.window.contentView.bottomAnchor
                                           constant:-12],
  ]];

  NSTabViewItem* unlockItem = [[NSTabViewItem alloc] initWithIdentifier:@"unlock"];
  unlockItem.label = jstr(labels, @"tabUnlock");
  unlockItem.view = [self buildUnlockTabWithLabels:labels direction:dir];
  [self.tabs addTabViewItem:unlockItem];

  NSTabViewItem* settingsItem = [[NSTabViewItem alloc] initWithIdentifier:@"settings"];
  settingsItem.label = jstr(labels, @"tabSettings");
  settingsItem.view = [self buildSettingsTabWithLabels:labels direction:dir];
  [self.tabs addTabViewItem:settingsItem];

  if (startSettings) {
    [self.tabs selectTabViewItemAtIndex:1];
  }

  [self.window center];
  [self.window makeKeyAndOrderFront:nil];
  if (!startSettings) {
    [self.window makeFirstResponder:self.securePwField];
  }
  return self;
}

- (NSView*)buildUnlockTabWithLabels:(NSDictionary*)labels
                          direction:(NSUserInterfaceLayoutDirection)dir {
  NSView* root = [[NSView alloc] initWithFrame:NSZeroRect];
  root.userInterfaceLayoutDirection = dir;

  NSStackView* stack = [[NSStackView alloc] initWithFrame:NSZeroRect];
  stack.orientation = NSUserInterfaceLayoutOrientationVertical;
  stack.alignment = NSLayoutAttributeLeading;
  stack.spacing = 10;
  stack.translatesAutoresizingMaskIntoConstraints = NO;
  stack.userInterfaceLayoutDirection = dir;
  [root addSubview:stack];

  [NSLayoutConstraint activateConstraints:@[
    [stack.topAnchor constraintEqualToAnchor:root.topAnchor constant:12],
    [stack.leadingAnchor constraintEqualToAnchor:root.leadingAnchor constant:12],
    [stack.trailingAnchor constraintEqualToAnchor:root.trailingAnchor constant:-12],
    [stack.bottomAnchor constraintEqualToAnchor:root.bottomAnchor constant:-12],
  ]];

  self.headerTitle = make_label(jstr(labels, @"unlockHeading"),
                                [NSFont boldSystemFontOfSize:17],
                                [NSColor labelColor],
                                textAlign);
  self.headerSubtitle = make_label(@"",
                                   [NSFont systemFontOfSize:12],
                                   [NSColor secondaryLabelColor],
                                   textAlign);
  [stack addArrangedSubview:self.headerTitle];
  [stack addArrangedSubview:self.headerSubtitle];
  [self.headerTitle.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;
  [self.headerSubtitle.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSTextField* pwPrompt = make_label(jstr(labels, @"passwordLabel"),
                                     [NSFont systemFontOfSize:13],
                                     [NSColor labelColor],
                                     textAlign);
  [stack addArrangedSubview:pwPrompt];
  [pwPrompt.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSView* pwRow = [[NSView alloc] initWithFrame:NSZeroRect];
  pwRow.translatesAutoresizingMaskIntoConstraints = NO;
  pwRow.userInterfaceLayoutDirection = dir;
  [stack addArrangedSubview:pwRow];
  [pwRow.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;
  [pwRow.heightAnchor constraintEqualToConstant:30].active = YES;

  self.securePwField = [[NSSecureTextField alloc] initWithFrame:NSZeroRect];
  self.securePwField.placeholderString = jstr(labels, @"passwordPlaceholder");
  self.securePwField.alignment = textAlign;
  self.securePwField.translatesAutoresizingMaskIntoConstraints = NO;
  self.securePwField.target = self;
  self.securePwField.action = @selector(onUnlockClicked:);
  self.securePwField.delegate = self;

  self.plainPwField = [[NSTextField alloc] initWithFrame:NSZeroRect];
  self.plainPwField.placeholderString = jstr(labels, @"passwordPlaceholder");
  self.plainPwField.alignment = textAlign;
  self.plainPwField.translatesAutoresizingMaskIntoConstraints = NO;
  self.plainPwField.target = self;
  self.plainPwField.action = @selector(onUnlockClicked:);
  self.plainPwField.delegate = self;
  self.plainPwField.hidden = YES;

  self.togglePwBtn = [NSButton buttonWithTitle:@"👁"
                                        target:self
                                        action:@selector(onTogglePwClicked:)];
  self.togglePwBtn.toolTip = jstr(labels, @"togglePasswordTooltip");
  self.togglePwBtn.translatesAutoresizingMaskIntoConstraints = NO;

  [pwRow addSubview:self.securePwField];
  [pwRow addSubview:self.plainPwField];
  [pwRow addSubview:self.togglePwBtn];

  [NSLayoutConstraint activateConstraints:@[
    [self.securePwField.leadingAnchor constraintEqualToAnchor:pwRow.leadingAnchor],
    [self.securePwField.trailingAnchor constraintEqualToAnchor:self.togglePwBtn.leadingAnchor
                                                      constant:-6],
    [self.securePwField.centerYAnchor constraintEqualToAnchor:pwRow.centerYAnchor],
    [self.plainPwField.leadingAnchor constraintEqualToAnchor:self.securePwField.leadingAnchor],
    [self.plainPwField.trailingAnchor constraintEqualToAnchor:self.securePwField.trailingAnchor],
    [self.plainPwField.centerYAnchor constraintEqualToAnchor:self.securePwField.centerYAnchor],
    [self.togglePwBtn.trailingAnchor constraintEqualToAnchor:pwRow.trailingAnchor],
    [self.togglePwBtn.centerYAnchor constraintEqualToAnchor:pwRow.centerYAnchor],
    [self.togglePwBtn.widthAnchor constraintEqualToConstant:38],
  ]];

  self.bannerBox = [[NSView alloc] initWithFrame:NSZeroRect];
  self.bannerBox.wantsLayer = YES;
  self.bannerBox.layer.cornerRadius = 6;
  self.bannerBox.translatesAutoresizingMaskIntoConstraints = NO;
  self.bannerBox.hidden = YES;
  self.bannerLabel = make_label(@"", [NSFont systemFontOfSize:12], [NSColor labelColor], textAlign);
  [self.bannerBox addSubview:self.bannerLabel];
  [NSLayoutConstraint activateConstraints:@[
    [self.bannerLabel.topAnchor constraintEqualToAnchor:self.bannerBox.topAnchor constant:7],
    [self.bannerLabel.bottomAnchor constraintEqualToAnchor:self.bannerBox.bottomAnchor constant:-7],
    [self.bannerLabel.leadingAnchor constraintEqualToAnchor:self.bannerBox.leadingAnchor
                                                   constant:10],
    [self.bannerLabel.trailingAnchor constraintEqualToAnchor:self.bannerBox.trailingAnchor
                                                    constant:-10],
  ]];
  [stack addArrangedSubview:self.bannerBox];
  [self.bannerBox.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  self.progressBar = [[NSProgressIndicator alloc] initWithFrame:NSZeroRect];
  self.progressBar.style = NSProgressIndicatorStyleBar;
  self.progressBar.indeterminate = YES;
  self.progressBar.translatesAutoresizingMaskIntoConstraints = NO;
  self.progressBar.hidden = YES;
  [stack addArrangedSubview:self.progressBar];
  [self.progressBar.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSScrollView* scroll = [[NSScrollView alloc] initWithFrame:NSZeroRect];
  scroll.hasVerticalScroller = YES;
  scroll.borderType = NSBezelBorder;
  scroll.drawsBackground = NO;
  scroll.translatesAutoresizingMaskIntoConstraints = NO;

  BwFlippedView* docView = [[BwFlippedView alloc] initWithFrame:NSMakeRect(0, 0, 480, 200)];
  docView.translatesAutoresizingMaskIntoConstraints = NO;
  docView.userInterfaceLayoutDirection = dir;

  self.statusRowsStack = [[NSStackView alloc] initWithFrame:NSZeroRect];
  self.statusRowsStack.orientation = NSUserInterfaceLayoutOrientationVertical;
  self.statusRowsStack.alignment = NSLayoutAttributeLeading;
  self.statusRowsStack.spacing = 6;
  self.statusRowsStack.translatesAutoresizingMaskIntoConstraints = NO;
  self.statusRowsStack.userInterfaceLayoutDirection = dir;
  [docView addSubview:self.statusRowsStack];

  scroll.documentView = docView;
  [stack addArrangedSubview:scroll];
  [scroll.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;
  [scroll.heightAnchor constraintGreaterThanOrEqualToConstant:170].active = YES;
  [scroll setContentHuggingPriority:NSLayoutPriorityDefaultLow
                     forOrientation:NSLayoutConstraintOrientationVertical];

  [NSLayoutConstraint activateConstraints:@[
    [docView.widthAnchor constraintEqualToAnchor:scroll.contentView.widthAnchor],
    [self.statusRowsStack.topAnchor constraintEqualToAnchor:docView.topAnchor constant:8],
    [self.statusRowsStack.leadingAnchor constraintEqualToAnchor:docView.leadingAnchor constant:10],
    [self.statusRowsStack.trailingAnchor constraintEqualToAnchor:docView.trailingAnchor
                                                        constant:-10],
    [self.statusRowsStack.bottomAnchor constraintEqualToAnchor:docView.bottomAnchor constant:-8],
  ]];

  NSStackView* countdownRow = [[NSStackView alloc] initWithFrame:NSZeroRect];
  countdownRow.orientation = NSUserInterfaceLayoutOrientationHorizontal;
  countdownRow.spacing = 8;
  countdownRow.translatesAutoresizingMaskIntoConstraints = NO;
  countdownRow.userInterfaceLayoutDirection = dir;

  self.countdownLabel = make_label(@"",
                                   [NSFont systemFontOfSize:12],
                                   [NSColor secondaryLabelColor],
                                   textAlign);
  self.countdownLabel.hidden = YES;
  self.stayOpenBtn = [NSButton buttonWithTitle:jstr(labels, @"stayOpenButton")
                                        target:self
                                        action:@selector(onStayOpenClicked:)];
  self.stayOpenBtn.hidden = YES;
  [countdownRow addArrangedSubview:self.countdownLabel];
  [countdownRow addArrangedSubview:self.stayOpenBtn];
  [stack addArrangedSubview:countdownRow];
  [countdownRow.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSStackView* btnRow = [[NSStackView alloc] initWithFrame:NSZeroRect];
  btnRow.orientation = NSUserInterfaceLayoutOrientationHorizontal;
  btnRow.spacing = 10;
  btnRow.distribution = NSStackViewDistributionFillEqually;
  btnRow.translatesAutoresizingMaskIntoConstraints = NO;
  btnRow.userInterfaceLayoutDirection = dir;

  self.unlockBtn = [NSButton buttonWithTitle:self.lblUnlockBtn
                                      target:self
                                      action:@selector(onUnlockClicked:)];
  self.unlockBtn.keyEquivalent = @"\r";
  self.cancelBtn = [NSButton buttonWithTitle:self.lblCancelBtn
                                      target:self
                                      action:@selector(onCancelClicked:)];
  self.cancelBtn.keyEquivalent = @"\033";

  [btnRow addArrangedSubview:self.unlockBtn];
  [btnRow addArrangedSubview:self.cancelBtn];
  [stack addArrangedSubview:btnRow];
  [btnRow.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  return root;
}

- (NSView*)buildSettingsTabWithLabels:(NSDictionary*)labels
                            direction:(NSUserInterfaceLayoutDirection)dir {
  NSView* root = [[NSView alloc] initWithFrame:NSZeroRect];
  root.userInterfaceLayoutDirection = dir;

  NSScrollView* scroll = [[NSScrollView alloc] initWithFrame:NSZeroRect];
  scroll.hasVerticalScroller = YES;
  scroll.drawsBackground = NO;
  scroll.translatesAutoresizingMaskIntoConstraints = NO;

  BwFlippedView* docView = [[BwFlippedView alloc] initWithFrame:NSMakeRect(0, 0, 480, 420)];
  docView.translatesAutoresizingMaskIntoConstraints = NO;
  docView.userInterfaceLayoutDirection = dir;

  NSStackView* stack = [[NSStackView alloc] initWithFrame:NSZeroRect];
  stack.orientation = NSUserInterfaceLayoutOrientationVertical;
  stack.alignment = NSLayoutAttributeLeading;
  stack.spacing = 8;
  stack.translatesAutoresizingMaskIntoConstraints = NO;
  stack.userInterfaceLayoutDirection = dir;
  [docView addSubview:stack];

  scroll.documentView = docView;
  [root addSubview:scroll];

  NSView* footer = [[NSView alloc] initWithFrame:NSZeroRect];
  footer.translatesAutoresizingMaskIntoConstraints = NO;
  footer.userInterfaceLayoutDirection = dir;
  [root addSubview:footer];

  self.configPathLabel = make_label(@"",
                                    [NSFont systemFontOfSize:11],
                                    [NSColor secondaryLabelColor],
                                    textAlign);
  self.saveFeedbackLabel = make_label(@"",
                                      [NSFont systemFontOfSize:12],
                                      [NSColor labelColor],
                                      textAlign);
  self.saveBtn = [NSButton buttonWithTitle:jstr(labels, @"saveSettingsButton")
                                    target:self
                                    action:@selector(onSaveConfigClicked:)];
  self.saveBtn.translatesAutoresizingMaskIntoConstraints = NO;

  [footer addSubview:self.configPathLabel];
  [footer addSubview:self.saveFeedbackLabel];
  [footer addSubview:self.saveBtn];

  [NSLayoutConstraint activateConstraints:@[
    [scroll.topAnchor constraintEqualToAnchor:root.topAnchor constant:8],
    [scroll.leadingAnchor constraintEqualToAnchor:root.leadingAnchor constant:8],
    [scroll.trailingAnchor constraintEqualToAnchor:root.trailingAnchor constant:-8],
    [scroll.bottomAnchor constraintEqualToAnchor:footer.topAnchor constant:-8],
    [docView.widthAnchor constraintEqualToAnchor:scroll.contentView.widthAnchor],
    [stack.topAnchor constraintEqualToAnchor:docView.topAnchor constant:6],
    [stack.leadingAnchor constraintEqualToAnchor:docView.leadingAnchor constant:8],
    [stack.trailingAnchor constraintEqualToAnchor:docView.trailingAnchor constant:-8],
    [stack.bottomAnchor constraintEqualToAnchor:docView.bottomAnchor constant:-8],

    [footer.leadingAnchor constraintEqualToAnchor:root.leadingAnchor constant:12],
    [footer.trailingAnchor constraintEqualToAnchor:root.trailingAnchor constant:-12],
    [footer.bottomAnchor constraintEqualToAnchor:root.bottomAnchor constant:-10],
    [self.configPathLabel.topAnchor constraintEqualToAnchor:footer.topAnchor],
    [self.configPathLabel.leadingAnchor constraintEqualToAnchor:footer.leadingAnchor],
    [self.configPathLabel.trailingAnchor constraintEqualToAnchor:footer.trailingAnchor],
    [self.saveFeedbackLabel.topAnchor constraintEqualToAnchor:self.configPathLabel.bottomAnchor
                                                     constant:4],
    [self.saveFeedbackLabel.leadingAnchor constraintEqualToAnchor:footer.leadingAnchor],
    [self.saveFeedbackLabel.trailingAnchor constraintEqualToAnchor:self.saveBtn.leadingAnchor
                                                          constant:-8],
    [self.saveFeedbackLabel.bottomAnchor constraintEqualToAnchor:footer.bottomAnchor],
    [self.saveBtn.trailingAnchor constraintEqualToAnchor:footer.trailingAnchor],
    [self.saveBtn.centerYAnchor constraintEqualToAnchor:self.saveFeedbackLabel.centerYAnchor],
  ]];

  NSTextField* accountsHdr = make_label(jstr(labels, @"settingsAccountsGroup"),
                                        [NSFont boldSystemFontOfSize:13],
                                        [NSColor labelColor],
                                        textAlign);
  [stack addArrangedSubview:accountsHdr];
  [accountsHdr.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSTextField* primaryLbl = make_label(jstr(labels, @"settingsPrimaryLabel"),
                                       [NSFont systemFontOfSize:12],
                                       [NSColor secondaryLabelColor],
                                       textAlign);
  [stack addArrangedSubview:primaryLbl];
  [primaryLbl.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  self.primaryCombo = [[NSComboBox alloc] initWithFrame:NSZeroRect];
  self.primaryCombo.editable = YES;
  self.primaryCombo.translatesAutoresizingMaskIntoConstraints = NO;
  [stack addArrangedSubview:self.primaryCombo];
  [self.primaryCombo.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSTextField* alsoLbl = make_label(jstr(labels, @"settingsAlsoOpenLabel"),
                                    [NSFont systemFontOfSize:12],
                                    [NSColor secondaryLabelColor],
                                    textAlign);
  [stack addArrangedSubview:alsoLbl];
  [alsoLbl.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  self.alsoOpenStack = [[NSStackView alloc] initWithFrame:NSZeroRect];
  self.alsoOpenStack.orientation = NSUserInterfaceLayoutOrientationVertical;
  self.alsoOpenStack.alignment = NSLayoutAttributeLeading;
  self.alsoOpenStack.spacing = 4;
  self.alsoOpenStack.translatesAutoresizingMaskIntoConstraints = NO;
  self.alsoOpenStack.userInterfaceLayoutDirection = dir;
  [stack addArrangedSubview:self.alsoOpenStack];
  [self.alsoOpenStack.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSStackView* addRow = [[NSStackView alloc] initWithFrame:NSZeroRect];
  addRow.orientation = NSUserInterfaceLayoutOrientationHorizontal;
  addRow.spacing = 6;
  addRow.translatesAutoresizingMaskIntoConstraints = NO;
  addRow.userInterfaceLayoutDirection = dir;

  self.addAccountField = [[NSTextField alloc] initWithFrame:NSZeroRect];
  self.addAccountField.placeholderString = jstr(labels, @"settingsAddAccountPlaceholder");
  self.addAccountField.alignment = textAlign;
  self.addAccountBtn = [NSButton buttonWithTitle:jstr(labels, @"settingsAddAccountButton")
                                          target:self
                                          action:@selector(onAddAccountClicked:)];
  [addRow addArrangedSubview:self.addAccountField];
  [addRow addArrangedSubview:self.addAccountBtn];
  [stack addArrangedSubview:addRow];
  [addRow.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSTextField* browsersHdr = make_label(jstr(labels, @"settingsBrowsersGroup"),
                                        [NSFont boldSystemFontOfSize:13],
                                        [NSColor labelColor],
                                        textAlign);
  [stack addArrangedSubview:browsersHdr];
  [browsersHdr.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  self.extCheckbox = [NSButton checkboxWithTitle:jstr(labels, @"settingsBrowserExtensionsCheck")
                                          target:nil
                                          action:nil];
  self.extCheckbox.translatesAutoresizingMaskIntoConstraints = NO;
  [stack addArrangedSubview:self.extCheckbox];

  NSTextField* portsLbl = make_label(jstr(labels, @"settingsPortsLabel"),
                                     [NSFont systemFontOfSize:12],
                                     [NSColor secondaryLabelColor],
                                     textAlign);
  [stack addArrangedSubview:portsLbl];
  [portsLbl.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  self.portsField = [[NSTextField alloc] initWithFrame:NSZeroRect];
  self.portsField.placeholderString = jstr(labels, @"settingsPortsPlaceholder");
  self.portsField.alignment = textAlign;
  self.portsField.translatesAutoresizingMaskIntoConstraints = NO;
  [stack addArrangedSubview:self.portsField];
  [self.portsField.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSTextField* secNote = make_label(jstr(labels, @"settingsSecurityNote"),
                                    [NSFont systemFontOfSize:11],
                                    [NSColor secondaryLabelColor],
                                    textAlign);
  [stack addArrangedSubview:secNote];
  [secNote.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  NSStackView* browserTitleRow = [[NSStackView alloc] initWithFrame:NSZeroRect];
  browserTitleRow.orientation = NSUserInterfaceLayoutOrientationHorizontal;
  browserTitleRow.spacing = 8;
  browserTitleRow.translatesAutoresizingMaskIntoConstraints = NO;
  browserTitleRow.userInterfaceLayoutDirection = dir;
  NSTextField* openBrowsersLbl = make_label(jstr(labels, @"settingsOpenBrowsersLabel"),
                                            [NSFont systemFontOfSize:12],
                                            [NSColor labelColor],
                                            textAlign);
  self.refreshBrowsersBtn = [NSButton buttonWithTitle:jstr(labels, @"refreshButton")
                                               target:self
                                               action:@selector(onRefreshBrowsersClicked:)];
  [browserTitleRow addArrangedSubview:openBrowsersLbl];
  [browserTitleRow addArrangedSubview:self.refreshBrowsersBtn];
  [stack addArrangedSubview:browserTitleRow];
  [browserTitleRow.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  self.browsersStack = [[NSStackView alloc] initWithFrame:NSZeroRect];
  self.browsersStack.orientation = NSUserInterfaceLayoutOrientationVertical;
  self.browsersStack.alignment = NSLayoutAttributeLeading;
  self.browsersStack.spacing = 4;
  self.browsersStack.translatesAutoresizingMaskIntoConstraints = NO;
  self.browsersStack.userInterfaceLayoutDirection = dir;
  [stack addArrangedSubview:self.browsersStack];
  [self.browsersStack.widthAnchor constraintEqualToAnchor:stack.widthAnchor].active = YES;

  return root;
}

- (void)clearStack:(NSStackView*)stack {
  NSArray<NSView*>* views = [stack.arrangedSubviews copy];
  for (NSView* v in views) {
    [stack removeArrangedSubview:v];
    [v removeFromSuperview];
  }
}

- (void)rebuildAlsoOpenCheckboxes:(NSArray<NSString*>*)checkedEmails {
  [self clearStack:self.alsoOpenStack];
  alsoOpenBoxes.clear();

  NSMutableSet<NSString*>* checkedSet = [NSMutableSet set];
  for (NSString* e in checkedEmails) {
    [checkedSet addObject:e.lowercaseString];
  }

  NSMutableArray<NSString*>* ordered = [NSMutableArray array];
  NSMutableSet<NSString*>* seen = [NSMutableSet set];
  for (const auto& acc : knownAccounts) {
    NSString* norm = acc.email.lowercaseString;
    if (![seen containsObject:norm]) {
      [seen addObject:norm];
      [ordered addObject:acc.email];
    }
  }
  for (NSString* e in checkedEmails) {
    NSString* norm = e.lowercaseString;
    if (e.length > 0 && ![seen containsObject:norm]) {
      [seen addObject:norm];
      [ordered addObject:e];
    }
  }

  for (NSString* email in ordered) {
    NSString* title = email;
    for (const auto& acc : knownAccounts) {
      if ([acc.email.lowercaseString isEqualToString:email.lowercaseString] && acc.name.length > 0) {
        title = [NSString stringWithFormat:@"%@ (%@)", email, acc.name];
        break;
      }
    }
    NSButton* box = [NSButton checkboxWithTitle:title target:nil action:nil];
    box.state =
        [checkedSet containsObject:email.lowercaseString] ? NSControlStateValueOn : NSControlStateValueOff;
    [self.alsoOpenStack addArrangedSubview:box];
    alsoOpenBoxes.push_back({email, box});
  }
}

- (void)applyPatch:(NSDictionary*)patch {
  if ([patch[@"subtitle"] isKindOfClass:[NSString class]]) {
    self.headerSubtitle.stringValue = (NSString*)patch[@"subtitle"];
  }
  if (patch[@"busy"] != nil) {
    busy = [patch[@"busy"] boolValue];
    self.securePwField.enabled = !busy;
    self.plainPwField.enabled = !busy;
    self.togglePwBtn.enabled = !busy;
    self.unlockBtn.enabled = !busy;
    self.unlockBtn.title = busy ? self.lblUnlockingBtn : self.lblUnlockBtn;
    self.progressBar.hidden = !busy;
    if (busy) {
      [self.progressBar startAnimation:nil];
    } else {
      [self.progressBar stopAnimation:nil];
    }
  }
  if (patch[@"doneMode"] != nil) {
    doneMode = [patch[@"doneMode"] boolValue];
    self.unlockBtn.hidden = doneMode;
    self.cancelBtn.title = doneMode ? self.lblCloseBtn : self.lblCancelBtn;
  }
  if ([patch[@"clearPassword"] boolValue]) {
    [self clearPasswords];
  }
  if ([patch[@"focusPassword"] boolValue]) {
    [self.window makeFirstResponder:(pwVisible ? self.plainPwField : self.securePwField)];
  }
  if ([patch[@"bannerText"] isKindOfClass:[NSString class]]) {
    NSString* txt = (NSString*)patch[@"bannerText"];
    if (txt.length == 0) {
      self.bannerBox.hidden = YES;
      self.bannerLabel.stringValue = @"";
    } else {
      NSString* kind = jstr(patch, @"bannerKind");
      NSColor* bg = [[NSColor systemGreenColor] colorWithAlphaComponent:0.18];
      if ([kind isEqualToString:@"error"]) {
        bg = [[NSColor systemRedColor] colorWithAlphaComponent:0.18];
      } else if ([kind isEqualToString:@"warn"]) {
        bg = [[NSColor systemOrangeColor] colorWithAlphaComponent:0.20];
      } else if ([kind isEqualToString:@"info"]) {
        bg = [[NSColor systemBlueColor] colorWithAlphaComponent:0.16];
      }
      self.bannerBox.layer.backgroundColor = bg.CGColor;
      self.bannerLabel.stringValue = txt;
      self.bannerBox.hidden = NO;
    }
  }
  if ([patch[@"countdownText"] isKindOfClass:[NSString class]]) {
    NSString* cd = (NSString*)patch[@"countdownText"];
    BOOL show = cd.length > 0;
    self.countdownLabel.stringValue = cd;
    self.countdownLabel.hidden = !show;
    self.stayOpenBtn.hidden = !show;
  }
  if ([patch[@"rows"] isKindOfClass:[NSArray class]]) {
    [self clearStack:self.statusRowsStack];
    NSArray* rows = (NSArray*)patch[@"rows"];
    for (id item in rows) {
      if (![item isKindOfClass:[NSDictionary class]]) continue;
      NSDictionary* row = (NSDictionary*)item;
      NSString* icon = jstr(row, @"icon");
      NSString* kind = jstr(row, @"kind");
      NSString* title = jstr(row, @"title");
      NSString* detail = jstr(row, @"detail");

      NSColor* accent = [NSColor secondaryLabelColor];
      if ([kind isEqualToString:@"ok"]) accent = [NSColor systemGreenColor];
      else if ([kind isEqualToString:@"warn"]) accent = [NSColor systemOrangeColor];
      else if ([kind isEqualToString:@"error"]) accent = [NSColor systemRedColor];

      NSString* lineText = detail.length > 0
                               ? [NSString stringWithFormat:@"%@  %@\n    %@", icon, title, detail]
                               : [NSString stringWithFormat:@"%@  %@", icon, title];
      NSTextField* lbl = make_label(lineText, [NSFont systemFontOfSize:12.5], accent, textAlign);
      [self.statusRowsStack addArrangedSubview:lbl];
      [lbl.widthAnchor constraintEqualToAnchor:self.statusRowsStack.widthAnchor].active = YES;
    }
  }
  if ([patch[@"settings"] isKindOfClass:[NSDictionary class]]) {
    NSDictionary* s = (NSDictionary*)patch[@"settings"];
    knownAccounts.clear();
    [self.primaryCombo removeAllItems];
    if ([s[@"discoveredAccounts"] isKindOfClass:[NSArray class]]) {
      for (id item in (NSArray*)s[@"discoveredAccounts"]) {
        if (![item isKindOfClass:[NSDictionary class]]) continue;
        NSDictionary* d = (NSDictionary*)item;
        NSString* email = jstr(d, @"email");
        NSString* name = jstr(d, @"name");
        if (email.length > 0) {
          knownAccounts.push_back({email, name});
          [self.primaryCombo addItemWithObjectValue:email];
        }
      }
    }
    self.primaryCombo.stringValue = jstr(s, @"primary");
    NSMutableArray<NSString*>* also = [NSMutableArray array];
    if ([s[@"alsoOpen"] isKindOfClass:[NSArray class]]) {
      for (id e in (NSArray*)s[@"alsoOpen"]) {
        if ([e isKindOfClass:[NSString class]]) {
          [also addObject:(NSString*)e];
        }
      }
    }
    [self rebuildAlsoOpenCheckboxes:also];
    self.extCheckbox.state =
        [s[@"browserExtensions"] boolValue] ? NSControlStateValueOn : NSControlStateValueOff;
    self.portsField.stringValue = jstr(s, @"browserPortsText");
  }
  if ([patch[@"browsers"] isKindOfClass:[NSArray class]]) {
    [self clearStack:self.browsersStack];
    for (id item in (NSArray*)patch[@"browsers"]) {
      if (![item isKindOfClass:[NSDictionary class]]) continue;
      NSDictionary* line = (NSDictionary*)item;
      NSString* kind = jstr(line, @"kind");
      NSColor* color = [NSColor labelColor];
      if ([kind isEqualToString:@"warn"]) color = [NSColor systemOrangeColor];
      else if ([kind isEqualToString:@"muted"]) color = [NSColor secondaryLabelColor];
      NSTextField* lbl = make_label(jstr(line, @"text"), [NSFont systemFontOfSize:12], color, textAlign);
      [self.browsersStack addArrangedSubview:lbl];
      [lbl.widthAnchor constraintEqualToAnchor:self.browsersStack.widthAnchor].active = YES;
    }
  }
  if ([patch[@"configPath"] isKindOfClass:[NSString class]]) {
    self.configPathLabel.stringValue = (NSString*)patch[@"configPath"];
  }
  if ([patch[@"saveFeedback"] isKindOfClass:[NSString class]]) {
    NSString* fb = (NSString*)patch[@"saveFeedback"];
    NSString* kind = jstr(patch, @"saveFeedbackKind");
    self.saveFeedbackLabel.stringValue = fb;
    if ([kind isEqualToString:@"ok"]) {
      self.saveFeedbackLabel.textColor = [NSColor systemGreenColor];
    } else if ([kind isEqualToString:@"error"]) {
      self.saveFeedbackLabel.textColor = [NSColor systemRedColor];
    } else {
      self.saveFeedbackLabel.textColor = [NSColor secondaryLabelColor];
    }
  }
}

- (void)onUnlockClicked:(id)sender {
  (void)sender;
  if (!busy && !doneMode) {
    [self pushEvent:@{@"type" : @"unlock"}];
  }
}

- (void)onCancelClicked:(id)sender {
  (void)sender;
  [self pushEvent:@{@"type" : (doneMode ? @"close_requested" : @"cancel")}];
}

- (void)onStayOpenClicked:(id)sender {
  (void)sender;
  [self pushEvent:@{@"type" : @"stay_open"}];
}

- (void)onRefreshBrowsersClicked:(id)sender {
  (void)sender;
  [self pushEvent:@{@"type" : @"refresh_browsers"}];
}

- (void)onTogglePwClicked:(id)sender {
  (void)sender;
  if (!pwVisible) {
    self.plainPwField.stringValue = self.securePwField.stringValue;
    self.securePwField.hidden = YES;
    self.plainPwField.hidden = NO;
    pwVisible = true;
    [self.window makeFirstResponder:self.plainPwField];
  } else {
    self.securePwField.stringValue = self.plainPwField.stringValue;
    self.plainPwField.hidden = YES;
    self.securePwField.hidden = NO;
    pwVisible = false;
    [self.window makeFirstResponder:self.securePwField];
  }
}

- (void)onAddAccountClicked:(id)sender {
  (void)sender;
  NSString* email =
      [self.addAccountField.stringValue stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (email.length == 0) return;
  NSMutableArray<NSString*>* checked = [NSMutableArray array];
  for (const auto& entry : alsoOpenBoxes) {
    if (entry.button.state == NSControlStateValueOn) {
      [checked addObject:entry.email];
    }
  }
  [checked addObject:email];
  self.addAccountField.stringValue = @"";
  [self rebuildAlsoOpenCheckboxes:checked];
}

- (void)onSaveConfigClicked:(id)sender {
  (void)sender;
  NSMutableArray<NSString*>* also = [NSMutableArray array];
  for (const auto& entry : alsoOpenBoxes) {
    if (entry.button.state == NSControlStateValueOn) {
      [also addObject:entry.email];
    }
  }
  [self pushEvent:@{
    @"type" : @"save_config",
    @"primary" : self.primaryCombo.stringValue ?: @"",
    @"alsoOpen" : also,
    @"browserExtensions" : @(self.extCheckbox.state == NSControlStateValueOn),
    @"browserPortsText" : self.portsField.stringValue ?: @"",
  }];
}

- (NSString*)currentPassword {
  return pwVisible ? (self.plainPwField.stringValue ?: @"")
                   : (self.securePwField.stringValue ?: @"");
}

- (void)clearPasswords {
  self.securePwField.stringValue = @"";
  self.plainPwField.stringValue = @"";
}

- (void)closeWindow {
  [self clearPasswords];
  closed = true;
  if (self.window) {
    self.window.delegate = nil;
    [self.window orderOut:nil];
    [self.window close];
    self.window = nil;
  }
}

- (void)windowWillClose:(NSNotification*)notification {
  (void)notification;
  [self clearPasswords];
  closed = true;
  [self pushEvent:@{@"type" : @"closed"}];
}

@end

static BwUnlockController* g_ctrl = nil;

extern "C" {

int32_t ui_init(bool start_settings, const uint8_t* init_json, size_t init_len) {
  @autoreleasepool {
    [NSApplication sharedApplication];
    [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
    [NSApp finishLaunching];

    NSDictionary* initDict = @{};
    if (init_json != nullptr && init_len > 0) {
      NSData* data = [NSData dataWithBytes:init_json length:init_len];
      id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
      if ([parsed isKindOfClass:[NSDictionary class]]) {
        initDict = (NSDictionary*)parsed;
      }
    }

    g_ctrl = [[BwUnlockController alloc] initWithStartSettings:(start_settings ? YES : NO)
                                                      initDict:initDict];
    if (!g_ctrl) {
      return -1;
    }

    if (@available(macOS 14.0, *)) {
      [NSApp activate];
    } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
      [NSApp activateIgnoringOtherApps:YES];
#pragma clang diagnostic pop
    }
    return 0;
  }
}

int32_t ui_pump(uint8_t* out_buf, size_t out_cap) {
  @autoreleasepool {
    if (!g_ctrl) return -1;
    for (;;) {
      NSEvent* ev = [NSApp nextEventMatchingMask:NSEventMaskAny
                                       untilDate:nil
                                          inMode:NSDefaultRunLoopMode
                                         dequeue:YES];
      if (!ev) break;
      [NSApp sendEvent:ev];
    }
    [NSApp updateWindows];

    if (g_ctrl->events.empty()) {
      return g_ctrl->closed ? -1 : 0;
    }
    std::string front = std::move(g_ctrl->events.front());
    g_ctrl->events.pop_front();
    if (front.size() > out_cap || out_buf == nullptr) {
      return 0;
    }
    memcpy(out_buf, front.data(), front.size());
    return (int32_t)front.size();
  }
}

int32_t ui_take_password(uint8_t* out_buf, size_t out_cap) {
  @autoreleasepool {
    if (!g_ctrl || out_buf == nullptr || out_cap == 0) return -1;
    NSString* pw = [g_ctrl currentPassword];
    NSData* utf8 = [pw dataUsingEncoding:NSUTF8StringEncoding];
    if (!utf8) return -1;
    if (utf8.length > out_cap) return -2;
    if (utf8.length > 0) {
      memcpy(out_buf, utf8.bytes, utf8.length);
    }
    return (int32_t)utf8.length;
  }
}

int32_t ui_set_state(const uint8_t* patch_json, size_t patch_len) {
  @autoreleasepool {
    if (!g_ctrl || patch_json == nullptr || patch_len == 0) return -1;
    NSData* data = [NSData dataWithBytes:patch_json length:patch_len];
    id parsed = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![parsed isKindOfClass:[NSDictionary class]]) {
      return -1;
    }
    [g_ctrl applyPatch:(NSDictionary*)parsed];
    return 0;
  }
}

void ui_close(void) {
  @autoreleasepool {
    if (g_ctrl) {
      [g_ctrl closeWindow];
      g_ctrl = nil;
    }
  }
}

}  // extern "C"
