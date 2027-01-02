/**
 * Lightweight zero-dependency bilingual UI chrome translations (`zh-Hans`, `zh-Hant`, `en`).
 * Defaults cleanly to following the reader's chosen Scripture layout & script, with manual override.
 */
import type { LayoutMode, ZhScript } from './types';

export type UiLocale = 'zh-Hans' | 'zh-Hant' | 'en';
export type UiLangPref = 'auto' | UiLocale;

export function resolveUiLocale({
  uiLang,
  layout,
  zhScript,
}: {
  uiLang: UiLangPref;
  layout: LayoutMode;
  zhScript: ZhScript;
}): UiLocale {
  if (uiLang !== 'auto') return uiLang;
  if (layout === 'en-only') return 'en';
  if (zhScript === 'cmncbt') return 'zh-Hant';
  return 'zh-Hans';
}

/**
 * Auto-detects Traditional Chinese locales (Taiwan / Hong Kong / Macau) on first visit
 * without disrupting overseas Chinese bilingual defaults on English-OS phones.
 */
export function detectInitialZhScript(
  navigatorLang = typeof navigator !== 'undefined' ? navigator.language || '' : '',
): ZhScript {
  if (/^zh[-_](tw|hk|mo|hant)/i.test(navigatorLang)) {
    return 'cmncbt';
  }
  return 'cmncbs';
}

export interface UiCopy {
  brandName: string;
  brandAria: string;
  prevChapter: string;
  nextChapter: string;
  listen: string;
  flip: string;
  plans: string;
  notebook: string;
  search: string;
  readTab: string;
  offline: string;
  settings: string;
  fontSize: string;
  zhFontLabel: string;
  enFontLabel: string;
  zhFontSerif: string;
  zhFontSans: string;
  zhFontKai: string;
  colorScheme: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  scriptLabel: string;
  uiLangLabel: string;
  uiLangAuto: string;
  textFlowLabel: string;
  flowParagraph: string;
  flowVerse: string;
  flowVerseDesc: string;
  showVerseNumbersTitle: string;
  showVerseNumbersDesc: string;
  showHeadingsTitle: string;
  showHeadingsDesc: string;
  readingModeLabel: string;
  modeScroll: string;
  modeFlip: string;
  focusTitle: string;
  focusDesc: string;
  presentMode: string;
  presentModeDesc: string;
  presentExit: string;
  presentFullscreen: string;
  presentExitFullscreen: string;
  presentThemeLight: string;
  presentThemeDark: string;
  presentLayoutBilingual: string;
  presentLayoutZh: string;
  presentLayoutEn: string;
  presentHint: string;
  shortcutsHint: string;
  aboutAndLicenses: string;
  refreshApp: string;
  refreshingApp: string;
  updateAvailableBanner: string;
  updateNowBtn: string;
  updateReadyShort: string;
  lexiconAdmin: string;
  chapterGuide: string;
  bookIntro: string;
  calvinChip: string;
  calvinTabBtn: string;
  calvinSheetTitle: string;
  calvinLoading: string;
  calvinReadFullChapter: string;
  calvinNoVerseEntry: string;
  calvinSourceNote: string;
  calvinCitedRefs: string;
  calvinDigestBadge: string;
  calvinModeDigest: string;
  calvinModeFull: string;
  calvinShowOriginal: (min: number) => string;
  calvinBookLensTitle: (book: string) => string;
  calvinGuideTeaserLabel: string;
  calvinReadChapterDigest: string;
  calvinVersePreviewAction: string;
  calvinPrevVerse: string;
  calvinNextVerse: string;
  calvinCoverageVerse: string;
  calvinCoverageChapter: string;
  calvinSearchMode: string;
  calvinBookLevelTag: string;
  calvinChapterLevelTag: string;
  calvinVerseLevelTag: string;
  calvinExpandMore: (remaining: number) => string;
  calvinReadMinutes: (min: number) => string;
  shareChapter: string;
  copiedLink: string;
  browseBooks: string;
  // Studio musical drama banner
  dramaBadge: string;
  dramaSingingTag: string;
  dramaListenNow: string;
  dramaShare: string;
  dramaDismiss: string;
  // Deep-link audio CTA
  deepLinkPlayVerse: (v: number) => string;
  deepLinkPlayChapter: string;
  // VerseSheet
  playFromHere: string;
  bookmark: string;
  bookmarked: string;
  note: string;
  compareCuv: string;
  copyVerse: string;
  share: string;
  deepStudyGroup: string;
  interlinear: string;
  notesAndRefs: string;
  // Share Card 2.0
  shareCardTitle: string;
  passageRange: string;
  cardTheme: string;
  themeDawn: string;
  themeWalnut: string;
  themeParchment: string;
  cardAspect: string;
  aspectSquare: string;
  aspectStory: string;
  includeCuvLabel: string;
  wechatSaveHint: string;
  nativeShareBtn: string;
  downloadPngBtn: string;
  copyQuoteAndLink: string;
  copyDirectLink: string;
  copiedText: string;
  // Notebook Backup & Restore
  backupJsonBtn: string;
  restoreJsonBtn: string;
  storageSafetyTip: string;
  backupRestored: (notes: number, plans: number) => string;
  backupInvalid: string;
  // Reading plans & Bible Progress Map
  plansTabLabel: string;
  progressTabLabel: string;
  planMinutesPerDay: (min: number) => string;
  progressSummaryTitle: string;
  progressChaptersRead: (read: number, total: number) => string;
  progressOldTestament: string;
  progressNewTestament: string;
  progressCompletedBooks: (done: number, total: number) => string;
  progressMapTip: string;
  inviteGroupBtn: string;
  inviteCopied: string;
  // About modal
  aboutTitle: string;
  aboutSubtitle: string;
  aboutMission: string;
  aboutPrivacyTitle: string;
  aboutPrivacyBody: string;
  aboutLicensesTitle: string;
  aboutFeedbackTitle: string;
  aboutFeedbackBtn: string;
}

const ZH_HANS: UiCopy = {
  brandName: '悦读圣经',
  brandAria: '悦读圣经 · 回到顶部',
  prevChapter: '上一章',
  nextChapter: '下一章',
  listen: '朗读',
  flip: '翻页',
  plans: '计划',
  notebook: '笔记',
  search: '搜索',
  readTab: '阅读',
  offline: '离线',
  settings: '阅读设置',
  fontSize: '字号',
  zhFontLabel: '中文字体',
  enFontLabel: '英文字体',
  zhFontSerif: '宋体',
  zhFontSans: '思源黑体',
  zhFontKai: '楷体',
  colorScheme: '配色',
  themeSystem: '跟随系统',
  themeLight: '羊皮纸',
  themeDark: '夜间',
  scriptLabel: '简 / 繁',
  uiLangLabel: '界面',
  uiLangAuto: '跟随',
  textFlowLabel: '排版',
  flowParagraph: '自然段落',
  flowVerse: '逐节分行',
  flowVerseDesc: '单语模式下每节单独成行',
  showVerseNumbersTitle: '显示节号',
  showVerseNumbersDesc: '关闭后呈现纯净书卷排版',
  showHeadingsTitle: '显示小标题',
  showHeadingsDesc: '关闭后连续阅读，不中断文脉',
  readingModeLabel: '翻页',
  modeScroll: '上下滚动',
  modeFlip: '仿纸书翻页',
  focusTitle: '专注阅读',
  focusDesc: '隐藏导读与经节提示，只留经文',
  presentMode: '全屏共读',
  presentModeDesc: '投影 / 电视 / 小组同听大字模式',
  presentExit: '退出共读',
  presentFullscreen: '全屏',
  presentExitFullscreen: '退出全屏',
  presentThemeLight: '亮色',
  presentThemeDark: '暗色',
  presentLayoutBilingual: '双语',
  presentLayoutZh: '中文',
  presentLayoutEn: 'EN',
  presentHint: '空格播放/暂停 · ↑↓ 切换经节 · Esc 退出（音频继续）',
  shortcutsHint: '查看快捷键',
  aboutAndLicenses: '关于 · 版权与反馈',
  refreshApp: '刷新应用',
  refreshingApp: '正在刷新…',
  updateAvailableBanner: '发现新版本，点击立即刷新以加载最新更新。',
  updateNowBtn: '立即刷新',
  updateReadyShort: '更新版本',
  lexiconAdmin: '朗读正音词典（管理）',
  chapterGuide: '📖 本章导读',
  bookIntro: '🏛 书卷简介',
  calvinChip: '📜 加尔文',
  calvinTabBtn: '加尔文注释',
  calvinSheetTitle: '加尔文注释',
  calvinLoading: '正在加载加尔文注释…',
  calvinReadFullChapter: '阅读本章完整加尔文注释 →',
  calvinNoVerseEntry: '加尔文未单独注解本节，可浏览本章其余注释段落。',
  calvinSourceNote: '约翰·加尔文圣经注释（1844–1856 公版英译）',
  calvinCitedRefs: '引用经文（点击直达）',
  calvinDigestBadge: '中文精要 · 基于加尔文公版原文',
  calvinModeDigest: '中文精要',
  calvinModeFull: '精要 + 原文',
  calvinShowOriginal: (m) => `展开 1844 英文原文（约 ${m} 分钟）`,
  calvinBookLensTitle: (b) => `加尔文谈《${b}》`,
  calvinGuideTeaserLabel: '📜 加尔文视角',
  calvinReadChapterDigest: '阅读加尔文全章精要 →',
  calvinVersePreviewAction: '展开详解 →',
  calvinPrevVerse: '上一节',
  calvinNextVerse: '下一节',
  calvinCoverageVerse: '📜 含加尔文逐节中文精要',
  calvinCoverageChapter: '📜 含加尔文逐章中文精要',
  calvinSearchMode: '加尔文注释',
  calvinBookLevelTag: '整卷视角',
  calvinChapterLevelTag: '全章精要',
  calvinVerseLevelTag: '逐节精要',
  calvinExpandMore: (n) => `展开其余 ${n} 段原文`,
  calvinReadMinutes: (m) => `约 ${m} 分钟`,
  shareChapter: '分享本章',
  copiedLink: '✓ 已复制链接',
  browseBooks: '经卷目录',
  dramaBadge: '原创原声音乐剧',
  dramaSingingTag: '含圣诗唱段',
  dramaListenNow: '立即聆听',
  dramaShare: '分享',
  dramaDismiss: '隐藏提示',
  deepLinkPlayVerse: (v) => `播放此段朗读（从第 ${v} 节起）`,
  deepLinkPlayChapter: '播放本章音频',
  playFromHere: '▶ 从此朗读',
  bookmark: '☆ 收藏',
  bookmarked: '★ 已收藏',
  note: '✎ 笔记',
  compareCuv: '对照和合本',
  copyVerse: '复制',
  share: '分享',
  deepStudyGroup: '深入研读 · 英文资料',
  interlinear: '原文词义',
  notesAndRefs: '注释与串珠',
  shareCardTitle: '分享经文卡片',
  passageRange: '经节范围',
  cardTheme: '卡片风格',
  themeDawn: '晨曦暖光',
  themeWalnut: '胡桃鎏金',
  themeParchment: '宣纸手札',
  cardAspect: '画幅',
  aspectSquare: '方形卡片',
  aspectStory: '9:16 竖屏',
  includeCuvLabel: '附带和合本参考对照（方便微信/小组对比阅读）',
  wechatSaveHint: '提示：微信内可直接长按上方卡片图片保存或转发给好友',
  nativeShareBtn: '📤 分享卡片',
  downloadPngBtn: '⬇ 下载图片',
  copyQuoteAndLink: '📋 复制经文与链接',
  copyDirectLink: '🔗 复制链接',
  copiedText: '✓ 已复制',
  backupJsonBtn: '⬇ 备份数据',
  restoreJsonBtn: '⬆ 恢复备份',
  storageSafetyTip: '笔记与计划保存在本机浏览器中，建议添加到主屏幕或定期导出备份。',
  backupRestored: (notes, plans) => `已合并恢复 ${notes} 条笔记记录与 ${plans} 项读经打卡。`,
  backupInvalid: '备份文件格式无效，请选择悦读圣经导出的 JSON 备份文件。',
  plansTabLabel: '📖 读经计划',
  progressTabLabel: '🗺 全本进度',
  planMinutesPerDay: (min) => `约 ${min} 分钟/天`,
  progressSummaryTitle: '全本圣经阅读足迹',
  progressChaptersRead: (read, total) => `已读 ${read} / ${total} 章`,
  progressOldTestament: '旧约',
  progressNewTestament: '新约',
  progressCompletedBooks: (done, total) => `已读完 ${done} / ${total} 卷`,
  progressMapTip: '打开任何一章即自动记录在本机，点击书卷直接前往下一未读章节。',
  inviteGroupBtn: '📤 邀请小组同读',
  inviteCopied: '✓ 已复制小组邀请',
  aboutTitle: '关于悦读圣经 · Joyful Reader',
  aboutSubtitle: '100% 免费 · 零广告 · 无需登录 · 隐私本地优先',
  aboutMission:
    '悦读圣经致力于提供清澈、现代、忠实原文的中英双语圣经阅读体验，融合当代中文译本、Berean Standard Bible、1919 和合本译文亮点对照、全本 66 卷双语导读与原创原声圣经音乐剧。',
  aboutPrivacyTitle: '隐私承诺',
  aboutPrivacyBody:
    '您的高亮、书签、私人默想笔记和读经计划进度全部仅保存在您的设备本地（localStorage），不上传服务器，不植入任何广告或第三方追踪代码。',
  aboutLicensesTitle: '开放经文与资料授权',
  aboutFeedbackTitle: '反馈与纠错',
  aboutFeedbackBtn: '提交建议或反馈音画问题 →',
};

const ZH_HANT: UiCopy = {
  brandName: '悅讀聖經',
  brandAria: '悅讀聖經 · 回到頂部',
  prevChapter: '上一章',
  nextChapter: '下一章',
  listen: '朗讀',
  flip: '翻頁',
  plans: '計劃',
  notebook: '筆記',
  search: '搜尋',
  readTab: '閱讀',
  offline: '離線',
  settings: '閱讀設定',
  fontSize: '字號',
  zhFontLabel: '中文字體',
  enFontLabel: '英文字體',
  zhFontSerif: '宋體',
  zhFontSans: '思源黑體',
  zhFontKai: '楷體',
  colorScheme: '配色',
  themeSystem: '跟隨系統',
  themeLight: '羊皮紙',
  themeDark: '夜間',
  scriptLabel: '簡 / 繁',
  uiLangLabel: '介面',
  uiLangAuto: '跟隨',
  textFlowLabel: '排版',
  flowParagraph: '自然段落',
  flowVerse: '逐節分行',
  flowVerseDesc: '單語模式下每節單獨成行',
  showVerseNumbersTitle: '顯示節號',
  showVerseNumbersDesc: '關閉後呈現純淨書卷排版',
  showHeadingsTitle: '顯示小標題',
  showHeadingsDesc: '關閉後連續閱讀，不中斷文脈',
  readingModeLabel: '翻頁',
  modeScroll: '上下捲動',
  modeFlip: '仿紙書翻頁',
  focusTitle: '專注閱讀',
  focusDesc: '隱藏導讀與經節提示，只留經文',
  presentMode: '全屏共讀',
  presentModeDesc: '投影 / 電視 / 小組同聽大字模式',
  presentExit: '退出共讀',
  presentFullscreen: '全螢幕',
  presentExitFullscreen: '退出全螢幕',
  presentThemeLight: '亮色',
  presentThemeDark: '暗色',
  presentLayoutBilingual: '雙語',
  presentLayoutZh: '中文',
  presentLayoutEn: 'EN',
  presentHint: '空白鍵播放/暫停 · ↑↓ 切換經節 · Esc 退出（音訊繼續）',
  shortcutsHint: '檢視快捷鍵',
  aboutAndLicenses: '關於 · 版權與回饋',
  refreshApp: '重新整理應用',
  refreshingApp: '正在重新整理…',
  updateAvailableBanner: '發現新版本，點擊立即重新整理以載入最新更新。',
  updateNowBtn: '立即更新',
  updateReadyShort: '更新版本',
  lexiconAdmin: '朗讀正音詞典（管理）',
  chapterGuide: '📖 本章導讀',
  bookIntro: '🏛 書卷簡介',
  calvinChip: '📜 加爾文',
  calvinTabBtn: '加爾文注釋',
  calvinSheetTitle: '加爾文注釋',
  calvinLoading: '正在載入加爾文注釋…',
  calvinReadFullChapter: '閱讀本章完整加爾文注釋 →',
  calvinNoVerseEntry: '加爾文未單獨注解本節，可瀏覽本章其餘注釋段落。',
  calvinSourceNote: '約翰·加爾文聖經注釋（1844–1856 公版英譯）',
  calvinCitedRefs: '引用經文（點擊直達）',
  calvinDigestBadge: '中文精要 · 基於加爾文公版原文',
  calvinModeDigest: '中文精要',
  calvinModeFull: '精要 + 原文',
  calvinShowOriginal: (m) => `展開 1844 英文原文（約 ${m} 分鐘）`,
  calvinBookLensTitle: (b) => `加爾文談《${b}》`,
  calvinGuideTeaserLabel: '📜 加爾文視角',
  calvinReadChapterDigest: '閱讀加爾文全章精要 →',
  calvinVersePreviewAction: '展開詳解 →',
  calvinPrevVerse: '上一節',
  calvinNextVerse: '下一節',
  calvinCoverageVerse: '📜 含加爾文逐節中文精要',
  calvinCoverageChapter: '📜 含加爾文逐章中文精要',
  calvinSearchMode: '加爾文注釋',
  calvinBookLevelTag: '整卷視角',
  calvinChapterLevelTag: '全章精要',
  calvinVerseLevelTag: '逐節精要',
  calvinExpandMore: (n) => `展開其餘 ${n} 段原文`,
  calvinReadMinutes: (m) => `約 ${m} 分鐘`,
  shareChapter: '分享本章',
  copiedLink: '✓ 已複製連結',
  browseBooks: '經卷目錄',
  dramaBadge: '原創原聲音樂劇',
  dramaSingingTag: '含聖詩唱段',
  dramaListenNow: '立即聆聽',
  dramaShare: '分享',
  dramaDismiss: '隱藏提示',
  deepLinkPlayVerse: (v) => `播放此段朗讀（從第 ${v} 節起）`,
  deepLinkPlayChapter: '播放本章音訊',
  playFromHere: '▶ 從此朗讀',
  bookmark: '☆ 收藏',
  bookmarked: '★ 已收藏',
  note: '✎ 筆記',
  compareCuv: '對照和合本',
  copyVerse: '複製',
  share: '分享',
  deepStudyGroup: '深入研讀 · 英文資料',
  interlinear: '原文詞義',
  notesAndRefs: '註釋與串珠',
  shareCardTitle: '分享經文卡片',
  passageRange: '經節範圍',
  cardTheme: '卡片風格',
  themeDawn: '晨曦暖光',
  themeWalnut: '胡桃鎏金',
  themeParchment: '宣紙手札',
  cardAspect: '畫幅',
  aspectSquare: '方形卡片',
  aspectStory: '9:16 豎屏',
  includeCuvLabel: '附帶和合本參考對照（方便小組對比閱讀）',
  wechatSaveHint: '提示：微信或手機內可直接長按上方卡片圖片儲存或轉發給好友',
  nativeShareBtn: '📤 分享卡片',
  downloadPngBtn: '⬇ 下載圖片',
  copyQuoteAndLink: '📋 複製經文與連結',
  copyDirectLink: '🔗 複製連結',
  copiedText: '✓ 已複製',
  backupJsonBtn: '⬇ 備份資料',
  restoreJsonBtn: '⬆ 還原備份',
  storageSafetyTip: '筆記與計劃儲存在本機瀏覽器中，建議加入主畫面或定期匯出備份。',
  backupRestored: (notes, plans) => `已合併還原 ${notes} 條筆記記錄與 ${plans} 項讀經打卡。`,
  backupInvalid: '備份檔案格式無效，請選擇悅讀聖經匯出的 JSON 備份檔。',
  plansTabLabel: '📖 讀經計劃',
  progressTabLabel: '🗺 全本進度',
  planMinutesPerDay: (min) => `約 ${min} 分鐘/天`,
  progressSummaryTitle: '全本聖經閱讀足跡',
  progressChaptersRead: (read, total) => `已讀 ${read} / ${total} 章`,
  progressOldTestament: '舊約',
  progressNewTestament: '新約',
  progressCompletedBooks: (done, total) => `已讀完 ${done} / ${total} 卷`,
  progressMapTip: '打開任何一章即自動記錄在本機，點擊書卷直接前往下一未讀章節。',
  inviteGroupBtn: '📤 邀請小組同讀',
  inviteCopied: '✓ 已複製小組邀請',
  aboutTitle: '關於悅讀聖經 · Joyful Reader',
  aboutSubtitle: '100% 免費 · 零廣告 · 無需登入 · 隱私本機優先',
  aboutMission:
    '悅讀聖經致力於提供清澈、現代、忠實原文的中英雙語聖經閱讀體驗，融合當代中文譯本、Berean Standard Bible、1919 和合本譯文亮點對照、全本 66 卷雙語導讀與原創原聲聖經音樂劇。',
  aboutPrivacyTitle: '隱私承諾',
  aboutPrivacyBody:
    '您的高亮、書籤、私人默想筆記和讀經計劃進度全部僅儲存在您的裝置本機（localStorage），不上傳伺服器，不植入任何廣告或第三方追蹤程式。',
  aboutLicensesTitle: '開放經文與資料授權',
  aboutFeedbackTitle: '回饋與勘誤',
  aboutFeedbackBtn: '提交建議或回報音畫問題 →',
};

const EN: UiCopy = {
  brandName: 'Joyful Reader',
  brandAria: 'Joyful Reader · Back to top',
  prevChapter: 'Previous chapter',
  nextChapter: 'Next chapter',
  listen: 'Listen',
  flip: 'Flip',
  plans: 'Plans',
  notebook: 'Notes',
  search: 'Search',
  readTab: 'Read',
  offline: 'Offline',
  settings: 'Reading settings',
  fontSize: 'Size',
  zhFontLabel: 'ZH font',
  enFontLabel: 'EN font',
  zhFontSerif: 'Songti',
  zhFontSans: 'SiYuanHei',
  zhFontKai: 'Kaiti',
  colorScheme: 'Theme',
  themeSystem: 'System',
  themeLight: 'Paper',
  themeDark: 'Dark',
  scriptLabel: 'Chinese',
  uiLangLabel: 'UI',
  uiLangAuto: 'Auto',
  textFlowLabel: 'Layout',
  flowParagraph: 'Paragraphs',
  flowVerse: 'Verse by verse',
  flowVerseDesc: 'Start each verse on its own line (single-language)',
  showVerseNumbersTitle: 'Verse numbers',
  showVerseNumbersDesc: 'Turn off for a clean Reader’s Bible flow',
  showHeadingsTitle: 'Section headings',
  showHeadingsDesc: 'Turn off to read continuously without breaks',
  readingModeLabel: 'Paging',
  modeScroll: 'Scroll',
  modeFlip: 'Book Flip',
  focusTitle: 'Focus mode',
  focusDesc: 'Hide study guides and badges for pure reading',
  presentMode: 'Present',
  presentModeDesc: 'Full-screen group reading for TV, Zoom & fellowship',
  presentExit: 'Exit Present',
  presentFullscreen: 'Fullscreen',
  presentExitFullscreen: 'Exit Fullscreen',
  presentThemeLight: 'Light',
  presentThemeDark: 'Dark',
  presentLayoutBilingual: 'Bilingual',
  presentLayoutZh: '中文',
  presentLayoutEn: 'EN',
  presentHint: 'Space play/pause · ↑↓ step verse · Esc exit (audio keeps playing)',
  shortcutsHint: 'Keyboard shortcuts',
  aboutAndLicenses: 'About · Licenses & Feedback',
  refreshApp: 'Refresh app',
  refreshingApp: 'Refreshing…',
  updateAvailableBanner: 'A new version is ready. Refresh to load the latest update.',
  updateNowBtn: 'Refresh now',
  updateReadyShort: 'Update ready',
  lexiconAdmin: 'Pronunciation Lexicon (Admin)',
  chapterGuide: '📖 Chapter Guide',
  bookIntro: '🏛 Book Intro',
  calvinChip: '📜 Calvin',
  calvinTabBtn: 'Calvin',
  calvinSheetTitle: "Calvin's Commentary",
  calvinLoading: "Loading Calvin's Commentary…",
  calvinReadFullChapter: "Read full chapter in Calvin's Commentary →",
  calvinNoVerseEntry: 'Calvin did not comment on this specific verse; browse the chapter commentary.',
  calvinSourceNote: "John Calvin's Commentaries (CTS 1844–1856, Public Domain)",
  calvinCitedRefs: 'Cited Scripture (tap to jump)',
  calvinDigestBadge: 'Bilingual Digest · Based on Calvin',
  calvinModeDigest: 'Digest first',
  calvinModeFull: 'Full text',
  calvinShowOriginal: (m) => `Read full 1844 commentary (~${m} min)`,
  calvinBookLensTitle: (b) => `Calvin's Lens on ${b}`,
  calvinGuideTeaserLabel: "📜 Calvin's Take",
  calvinReadChapterDigest: "Open Calvin's chapter commentary →",
  calvinVersePreviewAction: 'Read full note →',
  calvinPrevVerse: 'Previous verse',
  calvinNextVerse: 'Next verse',
  calvinCoverageVerse: '📜 Calvin verse-by-verse digest',
  calvinCoverageChapter: '📜 Calvin chapter digest',
  calvinSearchMode: 'Calvin',
  calvinBookLevelTag: 'Book lens',
  calvinChapterLevelTag: 'Chapter digest',
  calvinVerseLevelTag: 'Verse digest',
  calvinExpandMore: (n) => `Read ${n} more paragraphs`,
  calvinReadMinutes: (m) => `~${m} min read`,
  shareChapter: 'Share chapter',
  copiedLink: '✓ Link copied',
  browseBooks: 'Books',
  dramaBadge: 'Studio Musical Drama',
  dramaSingingTag: 'Includes sung canticles',
  dramaListenNow: 'Listen now',
  dramaShare: 'Share',
  dramaDismiss: 'Dismiss',
  deepLinkPlayVerse: (v) => `Play audio from verse ${v}`,
  deepLinkPlayChapter: 'Play chapter audio',
  playFromHere: '▶ Play from here',
  bookmark: '☆ Save',
  bookmarked: '★ Saved',
  note: '✎ Note',
  compareCuv: 'Compare CUV',
  copyVerse: 'Copy',
  share: 'Share',
  deepStudyGroup: 'Deep Study · Original & Notes',
  interlinear: 'Interlinear',
  notesAndRefs: 'Notes & Cross-Refs',
  shareCardTitle: 'Share Verse Card',
  passageRange: 'Passage',
  cardTheme: 'Style',
  themeDawn: 'Morning Dawn',
  themeWalnut: 'Walnut Gold',
  themeParchment: 'Parchment',
  cardAspect: 'Format',
  aspectSquare: 'Square Card',
  aspectStory: '9:16 Story',
  includeCuvLabel: 'Include 1919 CUV comparison line',
  wechatSaveHint: 'Tip: On mobile / WeChat, press and hold the card image above to save or forward.',
  nativeShareBtn: '📤 Share Card',
  downloadPngBtn: '⬇ Save PNG',
  copyQuoteAndLink: '📋 Copy Quote & Link',
  copyDirectLink: '🔗 Copy Link',
  copiedText: '✓ Copied',
  backupJsonBtn: '⬇ Backup JSON',
  restoreJsonBtn: '⬆ Restore',
  storageSafetyTip: 'Notes live locally in this browser. Install to Home Screen or export a JSON backup to keep them safe.',
  backupRestored: (notes, plans) => `Restored & merged ${notes} study entries and ${plans} plan check-ins.`,
  backupInvalid: 'Invalid backup file. Please select a JSON backup exported from Joyful Reader.',
  plansTabLabel: '📖 Reading Plans',
  progressTabLabel: '🗺 Bible Progress',
  planMinutesPerDay: (min) => `~${min} min/day`,
  progressSummaryTitle: 'Whole-Bible Reading Map',
  progressChaptersRead: (read, total) => `${read} / ${total} chapters read`,
  progressOldTestament: 'Old Testament',
  progressNewTestament: 'New Testament',
  progressCompletedBooks: (done, total) => `${done} / ${total} books completed`,
  progressMapTip: 'Every chapter you read is tracked privately on this device. Tap any book to jump to its next unread chapter.',
  inviteGroupBtn: '📤 Share Plan',
  inviteCopied: '✓ Invite copied',
  aboutTitle: 'About Joyful Reader · 悦读圣经',
  aboutSubtitle: '100% Free · Zero Ads · No Account Required · Local-First Privacy',
  aboutMission:
    'Joyful Reader offers a calm, modern bilingual Bible reading experience pairing the Biblica Open Chinese Contemporary Bible and the Public Domain Berean Standard Bible with 1919 CUV clarity notes, 66-book study guides, and original studio musical dramas.',
  aboutPrivacyTitle: 'Privacy Pledge',
  aboutPrivacyBody:
    'Your highlights, bookmarks, personal notes, and reading-plan progress stay strictly on your own device (localStorage). We never run ads, sell data, or load third-party tracking scripts.',
  aboutLicensesTitle: 'Open Scripture & Dataset Licenses',
  aboutFeedbackTitle: 'Feedback & Bug Reports',
  aboutFeedbackBtn: 'Share feedback or report an issue →',
};

export const UI_STRINGS: Record<UiLocale, UiCopy> = {
  'zh-Hans': ZH_HANS,
  'zh-Hant': ZH_HANT,
  en: EN,
};

export function getUiCopy(locale: UiLocale): UiCopy {
  return UI_STRINGS[locale] || ZH_HANS;
}
