import type { TranslationBundle } from "../contract/index.ts";

export const HE_BUNDLE: TranslationBundle = {
  locale: "he",
  rtl: true,
  labels: {
    windowTitle: "פתיחת כספות Bitwarden",
    tabUnlock: "פתיחה",
    tabSettings: "הגדרות",
    unlockHeading: "פתיחת כספות Bitwarden",
    passwordLabel: "סיסמת הכספת האישית:",
    passwordPlaceholder: "הקלד את סיסמת האב ולחץ Enter",
    togglePasswordTooltip: "הצג או הסתר סיסמה",
    unlockButton: "פתח כספות",
    unlockingButton: "פותח...",
    closeButton: "סגור",
    cancelButton: "ביטול",
    stayOpenButton: "השאר פתוח",
    settingsAccountsGroup: "חשבונות לפתיחה",
    settingsPrimaryLabel: "חשבון ראשי (הסיסמה שמקלידים):",
    settingsAlsoOpenLabel: "חשבונות נוספים (הסיסמה נשלפת מהחשבון הראשי):",
    settingsAddAccountPlaceholder: "הוסף כתובת אימייל...",
    settingsAddAccountButton: "הוסף",
    settingsBrowsersGroup: "תוספי דפדפן",
    settingsBrowserExtensionsCheck: "פתיחה ונעילה משותפת עם תוספי הדפדפן",
    settingsPortsLabel: "פורטי ניפוי:",
    settingsPortsPlaceholder: "ריק = זיהוי אוטומטי (למשל 9222)",
    settingsSecurityNote:
      "הערת אבטחה: פורטי הניפוי המקומיים נגישים לתהליכים מקומיים במחשב. כשהתוסף פתוח, תהליך מקומי יכול לקרוא דרכם את הכספות.",
    settingsOpenBrowsersLabel: "דפדפנים פתוחים כרגע:",
    refreshButton: "רענן",
    saveSettingsButton: "שמור הגדרות",
  },
  tomlComments: {
    header: '# הגדרות "פתיחת כספות Bitwarden". שומרים, ובהפעלה הבאה זה נכנס לתוקף.',
    primary: "# החשבון שאת הסיסמה שלו מקלידים.",
    alsoOpen1: "# חשבונות נוספים לפתיחה. הסיסמה של כל אחד נשלפת מהכספת של primary,",
    alsoOpen2: "# מפריט עם אותו שם משתמש ואותה כתובת שרת. החשבון צריך להיות מחובר באפליקציה.",
    browserExtensions:
      "# true: גם תוספי הדפדפן נפתחים וננעלים יחד עם האפליקציה. false: מכבה את זה.",
    browserPorts:
      "# פורטי ניפוי מקומיים של דפדפנים (אופציונלי). רשימה ריקה [] או השמטה מפעילות זיהוי אוטומטי.",
    appPath:
      "# נתיב מפורש לאפליקציית Bitwarden Desktop או לקובץ AppImage (אופציונלי). השאר מושמט לזיהוי אוטומטי.",
  },
  messages: {
    subtitleNoConfig: "יפתח את החשבון הראשי של bitwarden.com ואת שאר החשבונות שיש להם סיסמה שמורה.",
    subtitlePrimaryOnly: (primary: string): string => `\u200Fחשבון ראשי: \u2066${primary}\u2069`,
    subtitleWithAlso: (primary: string, count: number): string =>
      count === 1
        ? `\u200F\u2066${primary}\u2069 ועוד כספת אחת`
        : `\u200F\u2066${primary}\u2069 ועוד ${count} כספות`,
    emptyPasswordError: "יש להקליד סיסמה.",
    passwordTooLongError: "הסיסמה ארוכה מהמגבלה הנתמכת.",
    wrongPrimaryPassword: "הסיסמה לא נכונה. נסה שוב.",
    noPrimaryAccount: "לא נמצא באפליקציה חשבון ראשי מחובר.",
    configErrorPrefix: "קובץ ההגדרות לא תקין:",
    unknownConfigKey: (key: string): string => `הגדרה לא מוכרת: ${key}`,
    invalidConfigValue: (key: string): string => `ערך לא מתאים: ${key}`,
    invalidListValue: (key: string): string => `ערך לא מתאים ברשימה: ${key}`,
    invalidPortValue: (raw: string): string => `פורט לא תקין: ${raw}`,
    syntaxErrorAtLine: (line: number): string => `שגיאת תחביר בשורה ${line}`,
    stepStopping: "סוגר מופע קודם של Bitwarden...",
    stepStarting: "מפעיל את Bitwarden עם ערוץ שליטה פרטי...",
    stepAttaching: "ממתין שהאפליקציה תהיה מוכנה...",
    stepSyncExtensions: "מסנכרן פתיחה משותפת עם תוספי הדפדפן...",
    stepUnlocking: "פותח את הכספות...",
    appAlreadyRunningInfo: 'Bitwarden כבר פועל; לחיצה על "פתח כספות" תסגור ותפעיל אותו מחדש.',
    statusPending: "ממתין לפתיחה",
    statusOpenInExtension: (browsers: string[]): string =>
      browsers.length > 0 ? `\u200Fפתוח בתוסף (\u2066${browsers.join(", ")}\u2069)` : "פתוח בתוסף",
    statusOpen: "פתוח",
    statusNoItem: "לא נמצאה סיסמה בכספת האישית",
    statusWrongPassword: "הסיסמה השמורה לא התאימה",
    statusLoggedOut: "לא מחובר באפליקציה",
    allOpenSuccess: "כל הכספות נפתחו בהצלחה.",
    partialUnlockWarning: "הפתיחה הסתיימה עם הערות — בדוק את הרשימה למטה.",
    unlockFailedPrefix: "הפתיחה האוטומטית נכשלה — אפשר לפתוח ידנית:",
    countdownSeconds: (secs: number): string =>
      secs === 1 ? "נסגר אוטומטית בעוד שנייה..." : `נסגר אוטומטית בעוד ${secs} שניות...`,
    browserWarningMissingNative: (port: number, emails: string[]): string =>
      `בדפדפן בפורט ${port} יש פרופיל (${emails.join(", ")}) שבו התוסף לא מורשה להתחבר לאפליקציה.`,
    browserWarningError: (port: number, detail: string): string =>
      `הדפדפן בפורט ${port}: ${detail}`,
    browserRowReady: (browserName: string, port: number, profileCount: number): string =>
      profileCount === 1
        ? `\u200Fדפדפן \u2066${browserName}\u2069 (פורט ${port}): פרופיל אחד עם תוסף Bitwarden`
        : `\u200Fדפדפן \u2066${browserName}\u2069 (פורט ${port}): ${profileCount} פרופילים עם תוסף Bitwarden`,
    browserRowNotRunning: (port: number): string => `פורט ${port}: דפדפן לא פתוח`,
    browserRowNoExtensions: (browserName: string, port: number): string =>
      `\u200Fדפדפן \u2066${browserName}\u2069 (פורט ${port}): לא נמצאו פרופילי תוסף פעילים`,
    browserProfileSummary: (
      browserName: string,
      port: number,
      emails: string[],
      nativeAllowed: boolean,
    ): string => {
      const who = emails.length > 0 ? `\u2066${emails.join(", ")}\u2069` : "ללא חשבונות מחוברים";
      const perm = nativeAllowed ? "מחובר לאפליקציה" : "חסרה הרשאת חיבור לאפליקציה";
      return `\u200F\u2066${browserName}\u2069 (${port}) — ${who} · ${perm}`;
    },
    noBrowsersDetected: "לא זוהו דפדפנים פתוחים עם פורט ניפוי מקומי.",
    settingsSaved: "ההגדרות נשמרו בהצלחה.",
    settingsSaveFailed: (detail: string): string => `שמירת ההגדרות נכשלה: ${detail}`,
    settingsPrimaryRequired: "יש לבחור או להקליד חשבון ראשי.",
    configPathPrefix: (path: string): string => `\u200Fקובץ הגדרות: \u2066${path}\u2069`,
  },
};
