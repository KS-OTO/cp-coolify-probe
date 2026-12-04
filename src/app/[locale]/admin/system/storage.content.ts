import { t, type Dictionary } from "intlayer";

/** 对象存储管理 Tab 字典（admin-storage） */
const content = {
  key: "admin-storage",
  content: {
    title: t({ "zh-CN": "对象存储", "zh-HK": "對象存儲", en: "Object Storage" }),
    description: t({
      "zh-CN": "配置 S3 兼容桶并把上传点路由到对象存储；密钥仅服务端保存。",
      "zh-HK": "配置 S3 相容桶並把上傳點路由到對象存儲；密鑰僅服務端保存。",
      en: "Configure S3-compatible buckets and route upload scopes; secrets stay server-side.",
    }),
    masterLabel: t({
      "zh-CN": "启用对象存储",
      "zh-HK": "啟用對象存儲",
      en: "Enable object storage",
    }),
    masterHint: t({
      "zh-CN": "关闭后全部上传点回落本地存储；桶配置与路由保留。",
      "zh-HK": "關閉後全部上傳點回落本地存儲；桶配置與路由保留。",
      en: "When off, all scopes fall back to local storage; bucket configs/routes are kept.",
    }),
    statusHealthy: t({
      "zh-CN": "存储路由与后端连接状态正常。",
      "zh-HK": "存儲路由與後端連接狀態正常。",
      en: "Storage routing and backend health look good.",
    }),
    statusMasterOff: t({
      "zh-CN": "对象存储总开关已关闭：上传回退本地；已绑定的私有对象在应用内不可读。",
      "zh-HK": "對象存儲總開關已關閉：上傳回落本地；已綁定的私有對象在應用內不可讀。",
      en: "Object storage is off: uploads fall back to local, and bound private objects are unreadable in the app.",
    }),
    statusRouteBroken: t({
      "zh-CN": "存在指向停用或缺失后端的路由，相关上传/读取会失败。",
      "zh-HK": "存在指向停用或缺失後端的路由，相關上傳/讀取會失敗。",
      en: "A route points to a disabled or missing backend; related uploads/reads will fail.",
    }),
    statusUntested: t({
      "zh-CN": "存在未通过连接测试的在用后端，建议先测试再承接流量。",
      "zh-HK": "存在未通過連接測試的在用後端，建議先測試再承接流量。",
      en: "A routed backend has not passed the connection test; test it before serving traffic.",
    }),
    manage2faRequired: t({
      "zh-CN": "当前管理员未启用两步验证，存储写操作已锁定。",
      "zh-HK": "當前管理員未啟用雙步驗證，存儲寫操作已鎖定。",
      en: "Two-factor authentication is required before changing storage settings.",
    }),
    enabledBadge: t({ "zh-CN": "已启用", "zh-HK": "已啟用", en: "Enabled" }),
    disabledBadge: t({ "zh-CN": "已停用", "zh-HK": "已停用", en: "Disabled" }),
    usedByPrefix: t({ "zh-CN": "被使用：", "zh-HK": "被使用：", en: "Used by: " }),
    unused: t({ "zh-CN": "未被路由使用", "zh-HK": "未被路由使用", en: "Not routed" }),
    requiredField: t({
      "zh-CN": "此项必填",
      "zh-HK": "此項必填",
      en: "This field is required",
    }),
    discardDraftTitle: t({
      "zh-CN": "放弃未保存的桶配置？",
      "zh-HK": "放棄未儲存的桶配置？",
      en: "Discard unsaved bucket changes?",
    }),
    discardDraftBody: t({
      "zh-CN": "当前桶配置尚未保存，继续编辑将丢弃这些修改。",
      "zh-HK": "當前桶配置尚未儲存，繼續編輯將丟棄這些修改。",
      en: "The current bucket draft is unsaved; continuing will discard those changes.",
    }),
    discardDraftAction: t({
      "zh-CN": "放弃并继续",
      "zh-HK": "放棄並繼續",
      en: "Discard and continue",
    }),
    disableMasterTitle: t({
      "zh-CN": "关闭对象存储？",
      "zh-HK": "關閉對象存儲？",
      en: "Turn off object storage?",
    }),
    disableMasterAction: t({
      "zh-CN": "确认关闭",
      "zh-HK": "確認關閉",
      en: "Turn off",
    }),
    disableMasterBody: t({
      "zh-CN": "关闭后上传回退本地；已绑定的私有对象（规则数据/诊断包）在应用内将不可读。",
      "zh-HK": "關閉後上傳回落本地；已綁定的私有對象（規則數據/診斷包）在應用內將不可讀。",
      en: "Uploads fall back to local; bound private objects (rule data/diagnostics) become unreadable in the app.",
    }),
    backendsTitle: t({ "zh-CN": "存储桶", "zh-HK": "存儲桶", en: "Buckets" }),
    addBackend: t({ "zh-CN": "新增存储桶", "zh-HK": "新增存儲桶", en: "Add bucket" }),
    editBackend: t({ "zh-CN": "编辑", "zh-HK": "編輯", en: "Edit" }),
    deleteBackend: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    emptyBackends: t({
      "zh-CN": "尚未配置存储桶。",
      "zh-HK": "尚未配置存儲桶。",
      en: "No buckets configured yet.",
    }),
    name: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    provider: t({ "zh-CN": "厂商", "zh-HK": "廠商", en: "Provider" }),
    providerCos: t({ "zh-CN": "腾讯云 COS", "zh-HK": "騰訊雲 COS", en: "Tencent COS" }),
    providerOss: t({ "zh-CN": "阿里云 OSS", "zh-HK": "阿里雲 OSS", en: "Alibaba OSS" }),
    providerS3: t({ "zh-CN": "标准 S3 兼容", "zh-HK": "標準 S3 相容", en: "S3-compatible" }),
    endpoint: t({ "zh-CN": "Endpoint", "zh-HK": "Endpoint", en: "Endpoint" }),
    endpointHint: t({
      "zh-CN":
        "COS/OSS 由桶名与地域自动生成，仅供服务端 API 调用，不能作为公开直链域名（直链请填下方「公开访问域名」）；标准 S3 请手填。",
      "zh-HK":
        "COS/OSS 由桶名與地域自動生成，僅供服務端 API 呼叫，不能作為公開直鏈域名（直鏈請填下方「公開訪問域名」）；標準 S3 請手填。",
      en: "COS/OSS derive this from bucket + region; it is API-only and must not be used as a public link (set Public base URL below). Enter one for S3-compatible.",
    }),
    region: t({ "zh-CN": "地域", "zh-HK": "地域", en: "Region" }),
    bucket: t({ "zh-CN": "桶名", "zh-HK": "桶名", en: "Bucket" }),
    accessKeyId: t({ "zh-CN": "AccessKey ID", "zh-HK": "AccessKey ID", en: "AccessKey ID" }),
    secret: t({ "zh-CN": "SecretKey", "zh-HK": "SecretKey", en: "SecretKey" }),
    secretHint: t({
      "zh-CN": "编辑时留空表示保持现有密钥；密钥永不回传。",
      "zh-HK": "編輯時留空表示保持現有密鑰；密鑰永不回傳。",
      en: "Leave blank when editing to keep the current secret; secrets are never returned.",
    }),
    publicBaseUrl: t({ "zh-CN": "公开访问域名", "zh-HK": "公開訪問域名", en: "Public base URL" }),
    publicBaseHint: t({
      "zh-CN":
        "公开读 scope（头像/站点 Logo）必填；阿里云 OSS 请填原生域名或 CDN，不能填 S3 Endpoint。私有 scope 可留空。",
      "zh-HK":
        "公開讀 scope（頭像/站點 Logo）必填；阿里雲 OSS 請填原生域名或 CDN，不能填 S3 Endpoint。私有 scope 可留空。",
      en: "Required for public scopes (avatar/site logo). Aliyun OSS must use its native domain or CDN, never the S3 endpoint. Optional for private scopes.",
    }),
    addressing: t({ "zh-CN": "寻址方式", "zh-HK": "尋址方式", en: "Addressing" }),
    addressingAuto: t({ "zh-CN": "自动", "zh-HK": "自動", en: "Auto" }),
    addressingVirtual: t({ "zh-CN": "虚拟托管", "zh-HK": "虛擬託管", en: "Virtual-hosted" }),
    addressingPath: t({ "zh-CN": "路径风格", "zh-HK": "路徑風格", en: "Path-style" }),
    enabled: t({ "zh-CN": "启用该桶", "zh-HK": "啟用該桶", en: "Enable this bucket" }),
    publicRead: t({
      "zh-CN": "允许公开读（头像 / 站点 Logo 必需）",
      "zh-HK": "允許公開讀（頭像 / 站點 Logo 必需）",
      en: "Allow public read (required for avatars / site logo)",
    }),
    publicReadHint: t({
      "zh-CN":
        "关闭时按私有读私有写处理：对象写入带私有 ACL，公开上传点无法绑定此桶。开启后系统会写入 public-read ACL，桶本身也须允许公共读——阿里云 OSS 需在桶设置中关闭「阻止公共访问」，否则上传与直链都会失败。",
      "zh-HK":
        "關閉時按私有讀私有寫處理：對象寫入帶私有 ACL，公開上傳點無法綁定此桶。開啟後系統會寫入 public-read ACL，桶本身也須允許公共讀——阿里雲 OSS 需在桶設定中關閉「阻止公共訪問」，否則上傳與直鏈都會失敗。",
      en: 'When off, objects are written private and public scopes cannot use this bucket. When on, the system writes a public-read ACL; the bucket itself must also allow public access — on Aliyun OSS, disable "Block Public Access" or uploads and direct links will fail.',
    }),
    save: t({ "zh-CN": "保存", "zh-HK": "儲存", en: "Save" }),
    saving: t({ "zh-CN": "保存中...", "zh-HK": "儲存中...", en: "Saving..." }),
    test: t({ "zh-CN": "测试连接", "zh-HK": "測試連接", en: "Test connection" }),
    testing: t({ "zh-CN": "测试中...", "zh-HK": "測試中...", en: "Testing..." }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    routesTitle: t({ "zh-CN": "上传点路由", "zh-HK": "上傳點路由", en: "Scope routing" }),
    routesHint: t({
      "zh-CN": "每个上传点可独立选择桶；本地表示回退本地存储。",
      "zh-HK": "每個上傳點可獨立選擇桶；本地表示回落本地存儲。",
      en: "Each scope can use its own bucket; Local falls back to local storage.",
    }),
    localOption: t({ "zh-CN": "本地存储", "zh-HK": "本地存儲", en: "Local storage" }),
    saveRoutes: t({ "zh-CN": "保存路由", "zh-HK": "儲存路由", en: "Save routes" }),
    scopeSiteLogo: t({ "zh-CN": "站点 Logo", "zh-HK": "站點 Logo", en: "Site logo" }),
    scopeAvatar: t({ "zh-CN": "用户头像", "zh-HK": "用戶頭像", en: "User avatar" }),
    scopeDocument: t({ "zh-CN": "规则数据文件", "zh-HK": "規則數據文件", en: "Rule-data files" }),
    scopeDiagnostics: t({ "zh-CN": "诊断包", "zh-HK": "診斷包", en: "Diagnostics bundle" }),
    publicReadBadge: t({ "zh-CN": "公开读", "zh-HK": "公開讀", en: "Public read" }),
    privateReadBadge: t({ "zh-CN": "私有读", "zh-HK": "私有讀", en: "Private read" }),
    publicScopeHint: t({
      "zh-CN": "此上传点需桶开启「允许公开读」（OSS 还需关闭桶的「阻止公共访问」）。",
      "zh-HK": "此上傳點需桶開啟「允許公開讀」（OSS 還需關閉桶的「阻止公共訪問」）。",
      en: "This scope requires a bucket with public read enabled (on OSS, disable the bucket's Block Public Access).",
    }),
    publicScopeBlocked: t({
      "zh-CN": "所选存储桶未开启公开读，保存路由会被拒绝。",
      "zh-HK": "所選存儲桶未開啟公開讀，儲存路由會被拒絕。",
      en: "The selected bucket does not allow public read; saving this route will be rejected.",
    }),
    warningTitle: t({
      "zh-CN": "切换对象存储前请阅读",
      "zh-HK": "切換對象存儲前請閱讀",
      en: "Before switching providers",
    }),
    warningBody: t({
      "zh-CN":
        "系统不会自动迁移既有对象。新上传写新桶；旧公开对象可能继续可读，但旧私有对象在应用内会立即不可读（读取始终按当前 scope 路由选桶）。如需回读，必须把该 scope 路由切回原桶，或到原桶手工取回；仅保留原桶配置与密钥不够。删除原桶前请确认已完成迁移或可弃用。注意：对象存储上的头像/规则数据/诊断包在用户注销或替换时不会自动删除，请为桶配置按前缀的生命周期清理规则。公开对象删除后 CDN/浏览器缓存可能仍保留，必要时应刷新 CDN。",
      "zh-HK":
        "系統不會自動遷移既有對象。新上傳寫新桶；舊公開對象可能繼續可讀，但舊私有對象在應用內會立即不可讀（讀取始終按當前 scope 路由選桶）。如需回讀，必須把該 scope 路由切回原桶，或到原桶手工取回；僅保留原桶配置與密鑰不夠。刪除原桶前請確認已完成遷移或可棄用。注意：對象存儲上的頭像/規則數據/診斷包在用戶註銷或替換時不會自動刪除，請為桶配置按前綴的生命週期清理規則。公開對象刪除後 CDN/瀏覽器緩存可能仍保留，必要時應刷新 CDN。",
      en: "Existing objects are not migrated. New uploads go to the new bucket; old public objects may remain readable, but old private objects become unreadable in the app immediately because reads always use the current scope route. To read them again, switch that scope route back to the original bucket or retrieve them manually; keeping the original bucket config and secret is not enough. Keep the old bucket until migration or deprecation is confirmed. Note: avatars, rule-data, and diagnostics stored in object storage are not deleted automatically on account deletion or replacement; configure prefix-based lifecycle rules on the bucket. CDN/browser caches may still retain deleted public objects; purge the CDN when needed.",
    }),
    secretConfigured: t({ "zh-CN": "密钥已配置", "zh-HK": "密鑰已配置", en: "Secret configured" }),
    secretMissing: t({ "zh-CN": "密钥未配置", "zh-HK": "密鑰未配置", en: "Secret missing" }),
    testNever: t({ "zh-CN": "尚未测试", "zh-HK": "尚未測試", en: "Not tested" }),
    testSuccess: t({ "zh-CN": "最近测试成功", "zh-HK": "最近測試成功", en: "Last test passed" }),
    testFailure: t({ "zh-CN": "最近测试失败", "zh-HK": "最近測試失敗", en: "Last test failed" }),
    loadFailed: t({
      "zh-CN": "加载对象存储配置失败",
      "zh-HK": "載入對象存儲配置失敗",
      en: "Failed to load storage settings",
    }),
    saveFailed: t({ "zh-CN": "保存失败", "zh-HK": "儲存失敗", en: "Save failed" }),
    deleteFailed: t({ "zh-CN": "删除失败", "zh-HK": "刪除失敗", en: "Delete failed" }),
    testFailed: t({
      "zh-CN": "连接测试失败",
      "zh-HK": "連接測試失敗",
      en: "Connection test failed",
    }),
    errorValidation: t({
      "zh-CN": "配置校验失败，请检查必填项与格式",
      "zh-HK": "配置校驗失敗，請檢查必填項與格式",
      en: "Validation failed; check required fields and formats",
    }),
    errorConflict: t({
      "zh-CN": "操作冲突",
      "zh-HK": "操作衝突",
      en: "Operation conflict",
    }),
    errorStorage: t({
      "zh-CN": "存储服务不可用，请检查桶配置与密钥",
      "zh-HK": "存儲服務不可用，請檢查桶配置與密鑰",
      en: "Storage is unavailable; check the bucket configuration and secret",
    }),
    errorRateLimited: t({
      "zh-CN": "操作过于频繁，请稍后再试",
      "zh-HK": "操作過於頻繁，請稍後再試",
      en: "Too many attempts; try again later",
    }),
    errorForbidden: t({
      "zh-CN": "无权限执行此操作",
      "zh-HK": "無權限執行此操作",
      en: "You do not have permission for this action",
    }),
    errorNotFound: t({
      "zh-CN": "目标不存在",
      "zh-HK": "目標不存在",
      en: "Target not found",
    }),
    errorUnknown: t({
      "zh-CN": "操作失败，请重试",
      "zh-HK": "操作失敗，請重試",
      en: "Operation failed; try again",
    }),
    retry: t({ "zh-CN": "重试", "zh-HK": "重試", en: "Retry" }),
    saved: t({ "zh-CN": "已保存", "zh-HK": "已儲存", en: "Saved" }),
    deleted: t({ "zh-CN": "已删除", "zh-HK": "已刪除", en: "Deleted" }),
    deleteConfirmTitle: t({
      "zh-CN": "删除存储桶配置？",
      "zh-HK": "刪除存儲桶配置？",
      en: "Delete storage backend?",
    }),
    deleteConfirmBody: t({
      "zh-CN":
        "桶内已有对象不会被删除，但本系统将丢失该桶的加密密钥与访问配置；旧 URL 可能失效，且不可恢复。",
      "zh-HK":
        "桶內已有對象不會被刪除，但本系統將丟失該桶的加密密鑰與訪問配置；舊 URL 可能失效，且不可恢復。",
      en: "Objects in the bucket are not deleted, but this system loses the encrypted secret and access config. Old URLs may break, and this cannot be undone.",
    }),
    deleteConfirmAction: t({
      "zh-CN": "确认删除",
      "zh-HK": "確認刪除",
      en: "Delete",
    }),
  },
} satisfies Dictionary;

export default content;
