# 班知了（ClassCicada）

面向班主任的**学生信息一体化管理工具**，在浏览器本地运行，数据全部存储在浏览器 localStorage / IndexedDB 中，无需后端。

> 班知了，一知就了。—— 原名「班级学生信息管理系统」，1.9.1 起统一使用「班知了」；数据目录与安卓包名未变，旧数据无缝沿用。
>
> 英文名 **ClassCicada**，仓库名与包名统一用 `class-cicada`。改名只涉及标识层：为兼容已安装版本，Electron 数据目录 `%APPDATA%\class-student-info-system`、安卓包名 `com.cmsms.classmanager`、localStorage 的 `csms_*` 键一律保持不变，升级不丢数据。



***

## 1. 技术栈



| 层    | 技术                                          |
| ---- | ------------------------------------------- |
| 框架   | Vue 3.4（`<script setup>` + Composition API） |
| 语言   | TypeScript 5.3（strict）                      |
| 构建   | Vite 5.4 + vue-tsc                          |
| 状态   | Pinia 2（setup store 风格）                     |
| 路由   | vue-router 4（hash 模式）                       |
| 图表   | Chart.js 4 + vue-chartjs                    |
| 表格   | SheetJS（xlsx）—— 所有模块 Excel 导入 / 导出          |
| 压缩包  | JSZip（社保卡照片打包、xlsx 内嵌图解析）                   |
| 照片   | idb-keyval（IndexedDB）+ 内置预览层（旋转 / 缩放 / 粘贴导入）    |
| 文档导出 | html2pdf.js（困难认定 PDF）、Word（模板导出）            |

## 2. 快速开始



```
npm install        # 安装依赖
npm run dev        # 开发服务器，端口 5173，自动打开浏览器
npm run build      # vue-tsc 类型检查 + vite 构建到 dist/
npm run preview    # 预览构建产物
npm run verify:backup -- "<备份JSON路径>"   # 用真实存储代码验证 v3 备份导入/导出/往返
```

> 已验证：
>
> `npm run build`
>
>  通过（零类型错误、约 7.4s）。
> 项目必须运行在
>
> **浏览器环境**
>
> （依赖 
>
> `localStorage`
>
> 、
>
> `IndexedDB`
>
> 、
>
> `fetch`
>
>  本地银行数据）。



***

## 3. 目录结构



```
class-cicada/
├── index.html                     # 入口 HTML
├── vite.config.ts                 # 端口 5173，自动打开；base './'
├── tsconfig.json                  # strict，@/* 指向 src/*
├── Dockerfile                     # Docker 镜像（node 构建 → node 运行：静态伺服 + 数据同步 API）
├── server.mjs                     # 服务端（纯 Node 内置模块）：伺服 dist/ + GET/PUT /api/state、/api/photos
├── nginx.conf                     # （历史产物，已由 server.mjs 替代，不再用于容器）
├── .dockerignore
├── reference/bankBranches.txt     # 银行网点原始数据（14.8 万条，"名称-行号" 每行一条，只读，勿手改）
├── public/data/bankBranches.index.json  # 构建期生成的银行名索引（约 290KB）
├── public/data/bankBranches/p0..p15.txt # 构建期生成的银行分片（按银行切分，按需加载）
├── scripts/                        # 验证脚本（esbuild 打包后 node 运行：verify:backup、test-alloc、test-report）
├── dist/                          # 构建产物
└── src/
    ├── main.ts                    # 注册 Pinia / Router + 预加载拼音库
    ├── App.vue                    # 全局布局：AppHeader + AppNav + router-view + Toast/Modal；全局 CSS 设计系统
    ├── layout/
    │   ├── AppHeader.vue          # 顶部栏：导入备份 / 导出备份 / 重置全部（刷新 store 由模块注册表统一驱动）
    │   └── AppNav.vue             # 主导航（由模块注册表自动生成）
    ├── router/index.ts            # 路由（由模块注册表自动生成，hash 模式）
    ├── views/HomePage.vue         # 首页仪表盘（统计卡 + 注册表生成的入口卡）
    ├── data/embeddedData.json     # 内置数据（发布版为空，reset 时回退用）
    ├── shared/                    # ★ 主架构（所有模块共用）
    │   ├── modules/
    │   │   └── registry.ts        # ★ 模块注册表（新增模块只需在此登记一条：路由/导航/首页入口/全局刷新自动生效）
    │   ├── schema/
    │   │   └── studentSchema.ts   # ★ 学生字段 Schema（英文 key ↔ 中文表头 的权威映射，导出表头从这里取）
    │   ├── store/
    │   │   ├── useStudentStore.ts # ★ 统一学生 store（students 一维数组唯一数据源，familyInfo 派生）
    │   │   ├── useUIStore.ts      # 全局 toast / modal
    │   │   └── useBankStore.ts    # 银行网点加载/搜索
    │   ├── types/
    │   │   ├── student.ts         # Student(v4 英文 key) / FamilyInfo / FamilyMember + Legacy*（迁移用）
    │   │   ├── common.ts          # 各模块业务类型（v2 英文 key）+ Legacy* + ModalConfig
    │   │   └── constant.ts        # 选项常量 / STORAGE_KEYS / 考试科目规则
    │   ├── utils/
    │   │   ├── storage.ts         # ★ 统一存储（v4-only，csms_students_v2；v3 中文 key 自动迁移回写并删旧 key）
    │   │   ├── serverSync.ts      # ★ 服务端同步层（NAS 部署时跨浏览器持久化：拉取合并 + 防抖推送 + 照片同步；本地部署自动降级）
    │   │   ├── migrate.ts         # ★ 全模块迁移库（v1 中文 key → v2 英文 key，各 store init 接入）
    │   │   ├── pinyinSearch.ts    # 拼音首字母搜索（pinyin-pro 按需加载 + 原文回退）
    │   │   └── formatHelper.ts    # 身份证提取、状态判断、预测、人均收入、本地日期等
    │   └── components/common/     # MyToast / MyModal（全局挂载于 App.vue）
    ├── modules/                   # ★ 按模块组织的页面（10 个）
    │   ├── basic-info/            # 学生基础信息（含统一基础信息表导入/模板）
    │   ├── difficulty/            # 困难认定
    │   ├── grade/                 # 成绩管理
    │   ├── club/                  # 选社团
    │   ├── dorm/                  # 宿舍管理
    │   ├── social-security/       # 社保卡管理
    │   ├── hygiene/               # 卫生值日
    │   ├── report/                # 报表填报
    │   ├── attendance/            # 考勤管理
    │   └── award/                 # 奖状管理（模板排版 / 批次名单 / 打印与 PDF）
    └── （旧编辑器体系：仅困难认定页面组件在用，均指向统一 store）
        ├── components/layout/EditorHeader.vue / EditorSidebar.vue
        ├── components/business/TabBasicInfo.vue / TabFamilyInfo.vue / TabTemplatePreview.vue / PredictionPanel.vue / FamilyMemberCard.vue
        ├── composables/useStudentEditor.ts
        ├── utils/  excelIO.ts / exportFile.ts   # 编辑器导出/模板工具
        └── views/EditorPage.vue        # 旧首页（未挂路由，参考实现）
```



***

## 4. 核心架构与设计模式

### 4.1 页面 / 路由一览



| 路径                 | 名称     | 页面文件                                             | 使用的 store                                          |
| ------------------ | ------ | ------------------------------------------------ | -------------------------------------------------- |
| `/`                | 首页仪表盘  | `views/HomePage.vue`                             | studentCore + socialSecurity + grade + club + dorm + hygiene + attendance |
| `/basic-info`      | 学生基础信息 | `modules/basic-info/BasicInfoPage.vue`           | studentCore                                        |
| `/difficulty`      | 困难认定   | `modules/difficulty/DifficultyPage.vue`          | **studentCore**（统一）+ ui                            |
| `/grade`           | 成绩管理   | `modules/grade/GradePage.vue`                    | grade + studentCore（选人）                            |
| `/club`            | 选社团    | `modules/club/ClubPage.vue`                      | club + studentCore                                 |
| `/dorm`            | 宿舍管理   | `modules/dorm/DormPage.vue`                      | dorm + studentCore                                 |
| `/social-security` | 社保卡管理  | `modules/social-security/SocialSecurityPage.vue` | socialSecurity + bank                              |
| `/hygiene`         | 卫生值日    | `modules/hygiene/HygienePage.vue`                | hygiene + studentCore                             |
| `/attendance`      | 考勤管理    | `modules/attendance/AttendancePage.vue`          | attendance + studentCore                          |
| `/report`          | 报表填报    | `modules/report/ReportPage.vue`                  | report + student/club/dorm/grade/ss/hygiene（实时匹配） |
| `/award`           | 奖状管理    | `modules/award/AwardPage.vue`                    | award + studentCore（获奖人取自学生名单）              |

> `route.meta.showSidebar`
>
>  为未使用的预留字段。

### 4.2 布局与全局组件



* `App.vue` 通过 `<Teleport to="head">` 注入全局 CSS 变量（`--primary`、`--gray-*`、`--sidebar-width` 等），所有子组件可直接使用。

* 全局挂载 `MyToast` / `MyModal`；Modal footer 内通过 `document.dispatchEvent` 与页面通信（如 `confirm-reset`）。

* **学生数据（studentCore）的自动保存在 App.vue 全局启动一次**（30s 间隔 + beforeunload），各页面只 `init()` 不再单独启停，避免离开页面后停掉全局保存。

### 4.3 数据模型约定（★ v4：数据层规范英文 key，中文表头由 Schema 提供）

2026-10-13 重构后**数据层全部使用规范英文 key**（`seq/name/gender/idNumber/...`），对象不再使用中文属性名；**中文表头**（导出 Excel 的列名、页面中文展示）由 `shared/schema/studentSchema.ts` 的 `STUDENT_FIELD_DEFS` / `FAMILY_MEMBER_FIELD_DEFS` 与各模块导出常量统一提供，`label → key` 双向映射（`STUDENT_FIELD_MAP` / `STUDENT_LABEL_TO_KEY`）。

* 核心实体：

  * `Student`：`seq/name/gender/ethnicity/birthDate/idNumber/formerResidence/guardianPhone/address/boardingStatus/lastDifficultyLevel/aidProject/amount/familyMembers/insurance/socialSecurity/grade/classNo/fatherPhone/motherPhone/householdRegion/subsidyType/remark/specialTags`。家庭成员只存非空成员；父/母姓名与工作单位由"家庭成员"按与学生关系（父子/父女/母子/母女，以"父/母"开头）维护。`specialTags?: string[]`（可选新增，v1.6.0）为特殊学生标签编码数组，仅存官方标准标签的稳定编码；其中家庭监护结构类（v1.7.0 起）为「基础状态 8 + 抚养方 2 + 后续状态 1（再婚）」三组短关键词自由拼接（如 `divorce`+`withFather` → 展示"离异-随父"；再婚派生继子女身份、不区分父/母方），编码 ↔ 中文名/组合映射由 `shared/types/specialTag.ts` 统一提供（统计口径全系统一致），旧 10 个长标签编码自动迁移兼容。

  * `FamilyInfo`：**派生视图，不再独立存储**——由 `Student` 记录经 `deriveFamilyInfo()` 生成（姓名/身份证/出生日期/民族/性别/户籍地址/联系电话/学生户籍地/现居住地址/困难等级/补助类型/备注），供困难认定编辑器预测、首页统计等逻辑读取。

  * `SocialSecurityCard` / `Exam` / `ScoreRecord` / `DormBuilding` / `DormRoom` / `DormBed` / `Club` / `ClubSelection`（均 v2 英文 key，如 `studentName/gradeClass/account/bank/bankBranch/bankCode`、`examName/examDate/total/avg/classRank/gradeRank`、`clubName/teacher/capacity/location`、`floor/roomNo/bedCount/bedNo/checkInDate`）。

### 4.4 Store 体系（★ 已统一为单一学生 store，v4 英文 key）

2026-10-05 起两套学生 store 已合并为一套；2026-10-06 起存储升级为 v3 一维结构；2026-10-13 起数据层英文化为 v4（自动迁移，见 4.5）：



| 项          | 说明                                                                               |
| ---------- | -------------------------------------------------------------------------------- |
| 唯一 store   | `shared/store/useStudentStore.ts`（id: `studentCore`），数据源为 `students: Student[]` 一维数组 |
| `familyInfo` | **计算属性（派生视图）**：由 `students` 实时生成，困难认定预测、首页统计等读取它完全兼容        |
| 使用方        | 首页 / 基础信息 / 困难认定 / 成绩 / 社团 / 宿舍 **全部共用同一 store 实例**                              |
| 同步机制       | 任何一处编辑（含困难认定页）→ `triggerAutoSave()` → 单一 key 写入，所有页面下次读取即最新                      |

困难认定页（旧组件）通过统一 store 读取 `familyInfo`、`currentTab`、`switchTab` 等，API 完全兼容，数据实时共享。

### 4.5 存储层设计（★ 无冗余，单一数据源，v4-only + 自动迁移）



| 模块        | localStorage key                          | 保存格式                                                 |
| --------- | ----------------------------------------- | ---------------------------------------------------- |
| 学生 + 家庭信息 | `csms_students_v2`                        | `{ students: Student[], savedAt, schemaVersion }` —— **一维数组，家庭信息并入学生记录，无重复** |
| 选社团       | `csms_club_v1`                            | `{ data: { clubs, selections }, savedAt, schemaVersion }`           |
| 宿舍        | `csms_dorm_v1`                            | `{ data: { buildings, rooms, beds }, savedAt, schemaVersion }`      |
| 成绩        | `csms_grade_v1`                           | `{ data: Exam[], savedAt, schemaVersion }`                          |
| 社保卡       | `csms_social_security_v1`                 | `{ data: SocialSecurityCard[], savedAt, schemaVersion }`            |
| 卫生值日      | `csms_hygiene_v1`                         | `{ data: { groups, areas, members, settings, duties, rotateOffsets, lastCategory }, savedAt, schemaVersion }` |
| 报表填报      | `csms_report_v1`                          | `{ data: { reports: Report[] }, savedAt, schemaVersion }`（报表只存表头快照 + 学生名单，行数据查看时实时匹配） |
| 考勤        | `csms_attendance_v1`                      | `{ data: { records, leaves, days }, savedAt, schemaVersion }`（`days` 为已登记的上课日） |
| 奖状        | `csms_award_v1`                           | `{ data: { templates, batches }, savedAt, schemaVersion }`（模板含 mm 排版与压缩底图；批次含名单、填词与打印记录） |
| 银行索引      | 无（HTTP 缓存）                            | 银行名索引 + 分片按需下载，不写 localStorage/sessionStorage（旧版 `csms_bank_data_v1` 缓存已废弃） |



* 唯一写入入口：`saveStudentData(students)`（`shared/utils/storage.ts`），仅写单一 key。

* **自动迁移（v3 中文 key → v4 英文 key）**：读取时若发现旧 key `csms_students_v1`（或 `csms_students_v2` 内存在中文 key 学生记录），`normalizeStudents` / `migrateStudentV3toV4` 自动迁移为 v4 英文 key 后写回新 key 并删除旧 key；各模块 store（club / grade / dorm / social-security / hygiene / report / attendance）的 `init` 统一接入 `shared/utils/migrate.ts` 的 `normalize*`，导入旧格式备份后模块数据自动转换，无需手工操作。项目未发布，不做旧版兼容分支（`Legacy*` 类型仅保留在 types 中供迁移函数使用）。

* **导出备份为干净结构（v4）**：`{ appVersion, schemaVersion, backupTime, students: Student[], club, dorm, grade, socialSecurity, hygiene, report, attendance }`（兼容 `students` 裸数组 或 `{ students, savedAt }` 两种形态）。

* **导入备份**：接受上述结构（v3 中文 key 学生与模块数据自动迁移），成功后由模块注册表统一刷新全部模块 store。**版本校验**：备份 `schemaVersion` 高于当前程序（`src/shared/utils/appVersion.ts` 的 `DATA_SCHEMA_VERSION`）时拒绝导入并提示"来自更高版本"（防脏数据污染）。

* 社保卡照片存 IndexedDB：数据库 `csms-social-security` / 仓库 `photos`，key `ss_photo_<序号>`（`modules/social-security/utils/photoStorage.ts`）。

### 4.6 全局备份 / 恢复 / 重置（AppHeader + 模块注册表）



* `exportAllBackup()`：导出干净 JSON（见上）；`importAllBackup(json)`：接受 v4 / 旧 v3 结构（自动迁移），成功后调用 `refreshAllModuleStores()`（`shared/modules/registry.ts`）按注册表统一刷新全部模块 store，失败提示"恢复失败：文件格式错误"；`resetAllData()`：清空全部 key，回退内置空数据并同样刷新。

* ⚠️ 备份 / 恢复**不含 IndexedDB 中的社保卡照片**（卡片只存 `hasPhoto` 标记；照片请用社保卡模块的 ZIP 导出单独备份）。

### 4.7 模块注册机制（★ 可扩展架构接口）

新增业务模块只需三步，路由 / 主导航 / 首页入口卡 / 全局数据刷新**全部自动生效**：

1. 在 `src/modules/<id>/` 实现页面组件与 store（setup 风格，init / CRUD / autosave 三件套，用 `saveModuleData/loadModuleData`）；
2. 在 `shared/modules/registry.ts` 的 `MODULES` 数组追加一条：`{ id, path, label, icon, color, desc, component, showInNav, showOnHome, refresh }`（`refresh` 用 `storeRefresh` 包装动态 import，惰性加载）；
3. 如需持久化，在 `shared/types/constant.ts` 的 `STORAGE_KEYS` 加 key（备份 / 恢复 / 重置自动覆盖，无需改 AppHeader）。

`registry.ts` 导出：`MODULES`（全部）、`NAV_MODULES`（主导航）、`HOME_MODULES`（首页入口）、`refreshAllModuleStores()`（导入/重置后统一刷新，学生核心 store 去重只刷一次）。

* ⚠️ 备份 / 恢复**不含 IndexedDB 中的社保卡照片**（卡片只存 `hasPhoto` 标记；照片请用社保卡模块的 ZIP 导出单独备份）。

### 4.8 版本控制（★ 应用版本 + 数据版本 + 服务端快照，2026-10-24 新增）

**应用版本与更新日志**

* 版本常量统一在 `src/shared/utils/appVersion.ts`：`APP_VERSION`（当前 1.9.6，须与 `package.json` version、`server.mjs` 顶部 `SERVER_VERSION` 三者一致）、`DATA_SCHEMA_VERSION`（当前 4）、`CHANGELOG`（更新日志，最新在前）。
* 界面入口：AppHeader「关于」弹窗展示版本号、数据结构版本与完整更新日志。

**数据版本控制（防脏数据污染 / 误处理）**

* 本地每模块存储记录、备份 JSON 顶层、服务端 `state.json` / `photos.json` 顶层均带 `schemaVersion`。
* 校验规则（全链路一致）：
  * 本地加载：记录的 `schemaVersion` 高于当前 → **拒绝加载**（返回空，防止旧程序误处理新数据）；
  * 备份导入：`schemaVersion` 高于当前 → 拒绝导入并提示"来自更高版本"（AppHeader toast）；
  * 服务端合并（PUT）：请求 `schemaVersion` 高于当前 → **409 拒绝**，低版本客户端不会污染新格式数据；
  * 前端拉取（pullFromServer）：服务端 `schemaVersion` 高于当前 → 跳过本次拉取。
* 版本相同或更低（含无版本头的旧备份）→ 正常加载 / 导入，旧格式走 `shared/utils/migrate.ts` 自动迁移。

**服务端历史快照与损坏自愈（server.mjs）**

* 每次 PUT 成功写入前，旧文件自动归档到 `<DATA_DIR>/history/`：`state-*.json` 保留最近 7 份（损坏自愈冷备）、`photos-*.json` 保留最近 10 份（超出自动清理最旧）。
* 读取时主文件 JSON 损坏 → 自动从最近文件级快照恢复主文件并继续服务（不静默丢数据）。
* `GET /api/health` 返回 `serverVersion` / `schemaVersion`，`GET /api/state`、`GET /api/photos` 响应带版本头。

### 4.9 数据容灾（★ 窗口化历史快照 + 一键恢复，2026-10-24）

**设计目标**：解决"历史快照全是 1 分钟内操作、无跨天覆盖"的容灾盲区；保留最近 7 天操作数据；云端数据可手动加载回退；总快照上限 50 条、超限才清理。

**窗口化降采样规则（服务端内嵌 history 与前端本地历史共用同一算法）**

* 距上一条已保留快照 **≤5 分钟** → 合并（只保留最新一条）；
* **>5 分钟** → 追加一条（代表该半小时窗口的最新状态）；
* **跨自然日** → 强制追加（防止 23:59 与次日 00:01 被 5 分钟窗口误合并）；
* **每日首条（firstOfDay）** 固定保留、不被 5 分钟窗口替换（与当日最后一条构成"最早 + 最新"对照，防脏数据写入瞬间无备份）；
* 上限 **50 条**（服务端）/ **15 条**（本地兜底），超限从最旧开始裁剪，天然保留近 7 天。

**快照元信息**：`{ id, ts, time, kind, schemaVersion, studentCount, checksum, firstOfDay }`；kind 标记来源（auto 自动保存 / import 导入 / reset 重置 / pre-restore 恢复前备份 / restore 恢复结果）。checksum 用于恢复时校验完整性，损坏条目自动拒绝恢复。

**恢复机制（AppHeader「数据恢复」面板）**

* 云端历史（NAS）：`GET /api/history` 轻量列表 → `POST /api/history/<id>/restore` 服务端校验（checksum + schemaVersion）→ 自动把当前状态备份为 `pre-restore` 快照 → 快照数据覆盖（各模块 savedAt 提升为当前，全设备接受）→ 前端拉取刷新全部模块；
* 本地历史（本机，离线兜底）：`csms_local_history`（15 条，规则同上），`restoreLocalSnapshot()` 直接回写本地并刷新，无需服务器；
* 恢复前自动备份当前数据，可随时再次回退；`GET /api/state` 响应剥离 history（避免每次拉取传输 50 条全量），历史仅供恢复 API 使用。

**本地快照写入时机**：`saveStudentData` / `saveModuleData` / `resetAllData` / `importAllBackup` 均防抖（500ms）追加本地历史（`shared/utils/dataHistory.ts`），标记对应 kind。

**发布维护约定（每次发版必须）**

1. 同步三处版本号：`appVersion.ts APP_VERSION`、`package.json version`、`server.mjs SERVER_VERSION`；
2. 在 `CHANGELOG` 顶部追加一条更新日志（version / date / notes）；
3. 若数据结构发生不兼容变更：`DATA_SCHEMA_VERSION + 1`，并在 `migrate.ts` 补迁移函数（否则旧数据加载会被版本校验拦下）。

**后端保存方式评估结论（2026-10-24）**

* **不更换存储技术栈**：数据量为班级规模（几十名学生 + 照片），单文件 JSON + 原子写零依赖、Docker 卷挂载即持久、跨浏览器合并语义简单；引入数据库（SQLite/Postgres）会增加部署复杂度且无必要收益。
* 原痛点（脏数据覆盖 / 误处理 / 文件损坏 / 无跨天容灾）已由"版本头校验 + 窗口化历史快照（每日首条 + 5 分钟窗口 + 50 条上限）+ 一键恢复 + 文件级损坏自愈"四层机制覆盖，等同"轻量级数据库的版本与备份能力"。

***

### 5.1 首页仪表盘（HomePage.vue）



* **数据总览**：学生总数 / 男生 / 女生 / 已购保险 / 已购社保（studentCore）。

* **模块数据**（7 张可点击统计卡）：


  * 困难认定：认定总数 + 各困难等级分布（来自 **studentCore.familyInfo，响应式**，编辑后即时刷新）

  * 成绩管理：考试数 / 当前考试名称 / 当前考试记录数

  * 选社团：社团数 / 总容量 / 学生数 / 已选 / 未选 / 选择率

  * 宿舍管理：楼栋数 / 房间数 / 床位数 / 已住 / 入住率

  * 社保卡：卡数 / 有照片 / 有银行

  * 基础信息：学生数 / 已购保险 / 已购社保

  * 卫生值日：小组数 / 值日成员 / 卫生区域 / 已排周数 / 当前值日

* **功能模块**：7 张入口卡；右上角 "导出数据" 生成双 sheet Excel。

### 5.2 学生基础信息（basic-info）



* 表格 + 搜索（姓名 / 身份证 / 序号）+ 过滤器（保险 / 社保 / 年级）。

* **表头排序（1.9.7）**：序号 / 姓名 / 性别 / 民族 / 出生年月 五列表头可点，升序 → 降序 → 取消三态循环，当前列箭头变 ▲/▼ 并高亮；姓名按拼音音序、数字段按数值比较；空值恒排最后；排序状态存 localStorage（`sort_basic_info`），下次打开保持。保险购买 / 社保年份两列**刻意不开排序**——它们是行内可编辑下拉/输入，排序后会出现"边改边跳行"。

* **去困难认定完善家庭信息（1.9.7）**：编辑弹窗里的 `a.member-nav-btn` 会带 `?student=身份证号&seq&name&tab=family` 跳转，目标页按"身份证 → 序号 → 姓名"依次定位、清空侧栏搜索词后选中该生并切到「家庭基本信息」栏，随后用 `router.replace` 清掉参数（重复进入不会重复定位）；跳转前先 `cancelEdit()` 关闭弹窗。定位用**监听路由参数**实现，不依赖 keep-alive 缓存（实测 `<keep-alive><router-view/></keep-alive>` 并未缓存页面组件，`onActivated` 不触发）。

* 行内编辑与弹窗编辑；完整度状态灯（8 必填字段 + 至少 1 位家庭成员）。
* **编辑弹窗含详细家庭信息**：打开编辑时可一并维护最多 6 组家庭成员（姓名 / 与学生关系 / 工作单位 / 职业 / 年收入 / 健康状况）与家庭基本信息（父亲联系电话 / 母亲联系电话 / 学生户籍地 / 补助类型 / 备注）；保存时自动过滤空白成员。父/母姓名、工作单位、现居住地址、困难等级由家庭成员与学生字段承载（"现居住地址/困难等级"与学生的"详细通讯地址/上一期困难等级认定"为同一字段）。

* **导入基础信息表**（`utils/basicInfoExcel.ts`）：统一表头 = 学生字段 (17) + 家庭成员 (6 组 ×7) + 家庭基本信息 (7 列：父亲联系电话 / 母亲联系电话 / 学生户籍地 / 现居住地址 / 困难等级 / 补助类型 / 备注，允许留空)；家庭成员分组列必须为新格式"家人N姓名"表头；**v3 起家庭信息直接并入学生记录**（导入返回一维 Student[]），困难认定数据一并可用。

* **下载填写模板**：生成《学生基础信息表\_填写模板.xlsx》，家庭信息列可留空。

* 导出 Excel：按当前筛选结果导出。

### 5.3 困难认定（difficulty）—— 旧编辑器体系（数据已统一）



* 组件：`EditorHeader` + `EditorSidebar` + 三个 Tab（学生基本信息 / 家庭基本信息 / 模板预览与导出）。

* 工具栏（2026-10-05 调整）：**导入基础信息表已移至学生基础信息页**；**家庭信息不再单独导入 / 导出**（家庭数据随基础信息表统一导入）。

* 保留：导出 Excel（认定表）、保存 / 加载 JSON、重置数据。

* 智能预测：`useStudentEditor` 基于统一 store 派生的 `familyInfo` 按姓名匹配生成预测（民族 / 性别 / 电话 / 困难等级），一键应用；父/母姓名、工作单位改由"家庭成员"维护，不再生成父/母成员预测。

* 模板预览与导出：`renderTemplateHTML` 生成认定表 HTML，可导出 Word / PDF；键盘左右键切换学生。

### 5.4 成绩管理（grade）

* 考试 CRUD（科目按年级自动过滤）；新建考试后自动按系统学生顺序带入全部同年级学生，序号连续 1..n（进入成绩录入时自动补齐新增学生，不再需要手动点「全部学生」）。

* 成绩录入（总分 / 平均分自动计算，班 / 年级排名自动重算）；班级排名按班级数字归一化分组（「7班」「07」「7」视为同一班），同班学生统一排名。

* **录入表头排序 / 冻结 / 筛选（1.9.7）**：
  * 排序：学号 `seq`、姓名 `studentName`（拼音）、班级 `classNo`（文本，数值化比较）、各科 `sub:<科目>`、总分 `total`、班排名 `classRank` 均可点表头三态排序；默认按学号升序，状态存 `sort_grade_scores`。
  * 冻结：`useFrozenColumns({storageKey:'fc_grade_scores', defaultCols:2})` 冻结「序号 + 姓名」，表头 📌 可改冻结边界、再点取消；表头吸顶仍由 `thead th{position:sticky;top:0}` 提供，`border-collapse` 用 `separate` 配合 sticky 列。
  * 筛选：「班级」表头 📥 面板按班级多选，选项自带人数，可搜索/全选/清空；统计栏显示「显示 N 人」。
  * 防跳行：分数输入框 `focus` 时快照当前行序（`sortHold/heldOrder`），录入过程中表格不再重排，`blur` 后按新分数/排名重新排序。
  * 定位修复：改分与删除都按**记录对象**（`ex.records.indexOf(record)`）定位，不再用显示下标——筛选/排序后删除不会删错学生。

* **成绩导入（两种来源，同一入口）**：
  * 在线阅卷系统成绩榜（多 sheet、两行表头）：自动识别「总分」sheet 与各单科 sheet，按合并单元格解析每科得分列；剔除末行统计行；学籍号为空时按「姓名 + 班级」匹配（班级归一化）。
  * 标准模板（单行表头）：`序号 | 姓名 | 学籍号 | 语文 | 数学 | 英语 | 道德与法治 | 历史 | 物理 | 生物 | 地理`；学籍号优先匹配，无学籍号回退姓名。
  * 导入结果以**系统学生顺序**为准展示，未匹配学生跳过并汇总提示，同名无法区分班级的单列提示；只写入本场考试启用的科目。

* 学科别名：`utils/subjectAlias.ts` —— 道德与法治兼容 道法 / 政治 / 思想品德 / 道德法治 / 道德与法制 / 政治与法治 等写法；导出用简称「道法」。

* Excel 导出（查分系统格式）：`学号 | 姓名 | 语文 | 数学 | 英语 | 道法 | 历史 | 物理 | 生物 | 地理 | 总分 | 班级排名 | 密码`——固定 8 科（未考科目留空）、学号连续编号、密码取 18 位身份证第 7–14 位生日（非 18 位留空）；下载的导入模板不含总分/班级排名（由系统计算）。

* 统计：记录数、平均 / 最高 / 最低、及格率、各科平均分；Chart.js 图表（科目平均分、分数段分布、总分前十）。

### 5.5 选社团（club）



* 社团管理：CRUD / 批量导入 / 下载模板；容量 + 实时已选人数、剩余名额、满员标记。

* 选社团：从 studentCore 一键导入名单，学生逐个选择（容量校验）；可清空。

* **随机分配未选学生**（新增）：`store.randomAssignUnselected()` —— Fisher-Yates 洗牌 + 轮转填充到容量未满社团，返回 `{assigned, skipped}`，页面确认后执行并提示结果。

* **导出汇总表**（格式已改）：`序号 | 姓名 | 班级 | 社团名称 | 指导老师`（未选学生社团列显示 "未选"，指导老师留空）。

* **导入汇总表**（新增）：`importSelectionTable(file, clubs, current)` —— 按 学籍号 / 姓名 匹配学生，校验社团存在性与容量，返回可应用结果与跳过原因（未找到 / 社团不存在 / 已满），页面应用后自动保存。

* 导出花名册（按社团分组 + 未选学生）。

### 5.6 宿舍管理（dorm）



* 楼栋（性别 / 楼层数）→ 房间（楼层 / 房号 / 床位数）→ 床位 三层 CRUD；批量建房间；改床位数自动增删床位。

* 床位可视化：点击床位分配 / 取消（学生姓名 / 学籍号 / 班级 / 入住日期）；按学生维度全局搜索。

* **床位分配弹窗（1.9.8）**：姓名只有一个输入框——点上去直接展开学生下拉，在框里继续打字即筛选（支持拼音首字母，如 `bh` → 布合力其），↑↓ 选、Enter 确认、Esc 关闭；下拉按楼栋性别过滤，已在其他床位的学生排在最后并标注「1号楼 302房 1床」，选中保存时自动从原床位移出，不会出现一人两床；姓名、附注字号统一为 13 / 12px，与表单一致。
* **床位图拖拽换床（1.9.8）**：按住学生卡片拖到另一张床——空床＝移动，已有人＝对调，可跨房间、跨楼层，靠近边缘自动滚动；拖动中有跟随标签、源卡片淡化、目标卡片蓝色虚线高亮，拖到空白处松手＝取消，换床后不会误开分配弹窗。触屏需长按约 0.26 秒再拖动（避免与上下滑动冲突）。
* **换床可撤销**：拖拽完成后提示条上出现「撤销」按钮，10 秒内可一键还原（对调和移动都可逆）。
* **查找定位**：床位图右上角可按姓名 / 班级 / 床号（含拼音首字母）搜索，命中的床位橙色描边、其余淡化，右侧显示「匹配 N 人」，回车滚动定位到第一个。

* 导出 / 导入宿舍表（楼栋 / 楼层 / 房间 / 床 / 学生）。

### 5.7 卫生值日（hygiene）—— 2026-10-08 新增

以小组为单位自动分工值日，本地可用、不处理请假/缺勤/跨组借调，按需求文档实现。

* **数据模型**：`HygieneGroup{编号,名称,排序,性别:''|'男'|'女'}`（性别='男'=男生组、='女'=女生组，模式1 按性别分工时分别建组；''=混合组，模式2 使用）/ `HygieneArea{名称,分类:室内|室外,需要人数,岗位分工}` / `HygieneMember{学籍号,姓名,性别,小组ID,岗位}`（以身份证号码与 studentCore 关联，已导入学生不重复出现）/ `HygieneSettings{模式,子模式,岗位轮换,性别分工,每周天数,周起始日期}` / `HygieneDuty{周序号,起始日期,结束日期,days[{日期,星期,小组ID,小组编号,小组名称,小组2ID?,小组2编号?,小组2名称?,assignments}]}`（模式1 每天两个小组：组1=男生组、组2=女生组），存储 key `csms_hygiene_v1`，随全局备份/恢复/重置。

* **分配模式（无论哪种模式，每天的值日都同时覆盖室内与室外卫生，自动保底补位）**：
  * 模式1 按性别分工：**值日小组是两个小组——男生组 + 女生组**。建组时须选择组类型「男生组/女生组」，排班时**男生组序列、女生组序列分别按天轮换**，每天由 1 个男生组 + 1 个女生组同时值日：男生组负责室外、女生组负责室内（**分工方向可在设置中切换：男外女内 / 男内女外**）。**「人数不足自动互补」为可选设置（默认关闭）**：关闭 = 两组只负责各自区域，人少岗位留空、人多在本类区域内消化；开启 = 男组不足由女组补室外、女组不足由男组补室内（合并后类别保底，纯男组/纯女组同样有保障）；
  * 模式2 不按性别：每天一个小组负责**全部区域**（室内+室外都包）。子模式A 整块包干（成员按序分配、确定性好调整）；子模式B 人数均分（随机打散到室内外全部区域）。两种子模式同样带室内外保底。
  * 分配为确定性随机（同一天结果可复现）；岗位轮换（同一小组多次值日组内自动调岗）为可选开关。

* **值日排班模型（纯轮次序列，2026-10-24 重构：值日完全脱离日历）**：值日以**"轮"**为单位（第 1 轮 → 第 2 轮 → …），**不绑定日期/星期/周次**——节假日调休无需调整排班，哪天执行值日由班主任按实际上课日推进（本轮执行完点「生成下一轮」）。**模式1（按性别分工）每轮由 1 个男生组 + 1 个女生组同时值日（两个序列分别轮换，男组负责室外、女组负责室内，方向可配置为男内女外）**；模式2 每轮一个小组负责全部区域（区域责任到人）。页面显示当前轮（第 X 轮 / 值日小组 / 室内 X 人 · 室外 Y 人），点击行展开成员明细——按小组分组（男生组/女生组，可逐人调整岗位与区域）；支持「生成下一轮 / 重新生成当前轮 / 撤销最近一轮 / 清空全部 / 历史轮次」与导出（本轮 Excel / 全部轮次 / 小组名单 / 复制文本 / 打印本轮总览·明细 / 打印全部轮次）。数据模型 `HygieneDuty{roundNo, groupId, group2Id?, assignments[]}`；**旧"周排班"记录（带日期/星期/周次）导入时自动丢弃**（重新生成即可）。纯函数 `utils/hygieneRound.ts`（`buildRound` 支持单序列/双序列轮换）。`hygieneWeek.ts`、`hygieneDate.ts` 已删除。

* **页面**：`HygienePage.vue` 双 tab ——「分组与区域」（从学生库导入/清空重导/同步学生信息、小组与区域 CRUD——**小组可标记组类型：男生组/女生组/混合组，支持按性别批量建组**、成员总览拼音搜索、工具栏**导出/打印小组名单**）与「值日排班」（设置面板：分配模式/子模式/性别分工方向/岗位轮换/人数不足互补，**无日期与周次设置**；当前轮展示 + 展开明细手动改岗位与区域、导出本轮/全部轮次/复制文本/打印、历史轮次列表）。

* **值日小组名单（2026-10-24 新增，从"分组与区域"直接导出）**：导出/打印"值日小组名单"——**与是否生成值日轮次无关**，随时可从「分组与区域」tab 工具栏导出。按性别分工（模式1）时**分块展示**：男生组 →「班级室外值日分工名单」（或按方向为室内）、女生组 →「班级室内值日分工名单」，混合组归「班级卫生值日分工名单」；模式2 全部小组归一张「班级卫生值日分工名单」。每块内按小组聚合成员，列为**组别 / 姓名 / 分工**（成员预设岗位，可为空）；**组别按小组名称跨行合并居中**（Excel 纵向合并单元格；打印版 rowspan 合并）。**未分组卫生委员（监督岗）不出现在名单中**。打印版室外块浅绿、室内块浅蓝色块区分，A4 可直接打印张贴。纯函数 `buildGroupRosterFromGroups` / `groupRosterToAoa`，逻辑由 `scripts/test-roster.cjs` 27 断言覆盖。

* **成员管理**：小组弹窗「成员管理」列出**未分组的值日成员**，搜索（支持拼音首字母）后一键加入当前组；已分到其他小组的不再显示，避免重复。学生库新学生先经页面「从学生库导入成员」进入值日名单（默认未分组）。

* **批量新建小组**（2026-10-08）：新建小组弹窗支持**模板批量创建**，模板 = 关键字 + 序号 + 关键字。直接输入 `第1组` / `第一组` / `组1` / `{n}组` 均可自动识别序号位置；序号格式可选"跟随模板 / 阿拉伯数字 / 中文大写"（如 `第1组`→第1组、第2组…；`第一组`→第一组、第二组…；也可强制 `第1组` 配中文格式得到第一组、第二组）。可设起始序号与数量（1–60），实时预览，自动检测编号冲突。纯函数在 `utils/hygieneTemplate.ts`（`toChineseNum`/`parseTemplate`/`generateNames`）。

* **卫生委员**（2026-10-08）：岗位支持快捷选择「卫生委员」（人数不限，另有「组长」选项）。指定为卫生委员的学生：加入小组 → 正常参与该组值日，岗位为卫生委员；不加入小组（保持未分组）→ 只认定为卫生委员监督岗，不参与分工、不在值日表中出现。成员总览以徽标区分（绿色=参与值日，黄色=未分组监督）；首页统计卡显示卫生委员总数。

* **区域岗位分工**（2026-10-08）：编辑卫生区域可预设「岗位分工」（可为空，顿号/逗号分隔，如"扫地、拖地、擦窗、倒垃圾"）。生成值日表时，分到该区域的成员**按顺序自动获得岗位**（第1人第1岗、第2人第2岗…，超出岗位数则为空）；成员已预设岗位（卫生委员/组长）优先保留。区域列表显示预设岗位；成员管理的岗位输入候选 = 内置（卫生委员/组长）+ 全部区域的预设岗位，可直接选用。分配算法纯函数 `applyAreaJobs`/`parseJobs` 位于 `utils/hygieneAlloc.ts`。

* **核心文件**：`store/useHygieneStore.ts`（CRUD+轮值+轮次生成）、`utils/hygieneAlloc.ts`（纯函数分配算法，Node 可测）、`utils/hygieneRound.ts`（轮次序列纯函数）、`utils/hygieneTemplate.ts`（批量模板）、`utils/hygieneExport.ts`（Excel/文本/打印）、`components/GroupDialog.vue`、`components/AreaDialog.vue`。

* **验证**：`node scripts/test-alloc.cjs`（esbuild 编译纯函数后跑断言：模式1 双小组（男组/女组分别分配、三态+溢出、反向分工、纯男组/纯女组保底、**互补开关——关闭后两组只负责各自区域不跨组补位**）/ 模式2A 整组全区域 + offset 轮换 / 2B 均分 / 超员缺员 / 确定性 / 小组批量模板 / 区域岗位分工拆分与按序填充 / **室内外类别保底** / **轮次序列 buildRound 单序列与双序列（男女序列分别轮换）轮换顺序与循环**）与 `node scripts/test-roster.cjs`（值日小组名单分块/合并/方向 25 断言）全部通过；`npm run build` 零类型错误。

### 5.8 社保卡管理（social-security）



* 卡片 CRUD（序号 / 姓名 / 性别 / 民族 / 学籍号 / 年级班级 / 收款账户 / 银行 / 开户行名称 / 行号 / 备注）。

* 照片：上传 / 粘贴压缩后存 IndexedDB（长边 600px），列表显示缩略图；双击缩略图打开内置预览层——顺时针/逆时针旋转（← →）、滚轮缩放、双击图片复位、Esc 关闭、下载原图，旋转 90°/270° 时按视口自动互换宽高上限；手机端单击缩略图直接打开。

* 照片录入：编辑对话框支持 **Ctrl + V 直接粘贴** 截图/复制的图片（也支持「粘贴剪贴板图片」按钮与点击上传），只识别图片内容，不干扰输入框粘贴文字。

* 银行联动：输入收款账户（社保卡号）后按卡 BIN 自动识别「收款人银行」（如 `621467…` → 中国建设银行；换卡号导致银行变化时清空原开户行与行号）。开户行名称与行号**支持手动输入**：系统里查不到的网点（新设、改名、地方小机构）不必先选银行，可直接填写开户行全称与行号；选中支行会自动回填行号，行号不是 12 位数字时只提示、不阻止保存。开户行数据为**构建期预处理**：`reference/bankBranches.txt`（清洗后 145,196 条，只读）→ `npm run gen:bank` 生成 282KB 银行名索引 + 16 个按银行切分的分片；页面只加载索引，搜索某家银行时按需下载其所在分片、只解码这一小段，支持空格多关键词搜索并自动填充行号。

* **导出（1.9.1 起两种方式）**：工具栏「导出Excel ▾」下拉选择——
    * **压缩包**：`社保卡信息.xlsx`（含 "照片文件名" 列）+ `社保卡照片/序号_姓名.jpg` 照片原文件，任何软件都能打开，照片不丢失；
    * **单文件（照片嵌入单元格）**：一个 `社保卡信息_嵌入照片_日期.xlsx`，照片用 WPS 的 `DISPIMG` 函数嵌入单元格（`utils/dispimgXlsx.ts` 在 SheetJS 产物上补 `xl/cellimages.xml`、`cellimages.xml.rels`、`workbook.xml.rels` 的 cellImage 关系、`[Content_Types]` Override 与 `xl/media` 图片，单元格写 `_xlfn.DISPIMG("ID_xxx",1)`）。**WPS 专有格式，微软 Excel 打开照片单元格显示 #NAME?**，适合直接打印上交。

* **导入**：支持 ZIP（自动恢复照片到 IndexedDB）与普通 .xlsx/.xls（自动提取 DISPIMG 内嵌照片，兼容 WPS 导出；本系统导出的嵌入版也可直接导回还原照片）。

### 5.9 报表填报（report，2026-10-11 新增）

面向班主任的**自定义报表工具**：不落值快照、查看时实时从各模块按学生匹配取值，模块数据更新后报表自动反映最新值。

* **报表列表**：卡片式增删改查 + 复制（快速派生相似报表）；显示表头数 / 学生数 / 名单来源 / 更新时间。

* **设计器（新增/编辑）**：
  * 报表标题可填（显示于首行；留空则表头从第一行开始）；
  * 名单两种来源：**系统学生名单**（随学生信息自动更新）/ **自定义名单**（弹窗粘贴姓名列表，按行切割、自动清洗序号前缀/多余字段，学生必须在系统内，顺序以粘贴为准并持久化；未匹配与重名姓名会提示，重名可在查看页切换绑定）；
  * 表头设计：左侧字段库按模块分组（学生基础信息 / 困难认定 / 选社团 / 宿舍管理 / 社保卡管理 / 卫生值日 + 成绩管理按考试动态展开），支持模块"全选/清空"、字段搜索（拼音首字母）、排序类型徽标（数值/字典序/拼音）；右侧已选表头 ↑↓ 调序、删除、清空；
  * **自定义表头**（2026-10-11）：点"＋ 自定义列"添加用户自建关键字列，用于维护报表专有数据（如备注、是否住宿、联系电话等），支持 7 种数据类型：**文本**（单行输入框）/ **多行文本**（长备注）/ **数字**（数值输入、可数值排序）/ **单选**（自定义选项的下拉列表）/ **布尔值**（是/否下拉）/ **复选框**（勾选=是）/ **日期**（日期选择器）；单选列需预先填写选项列表（每行一个或顿号/逗号分隔）；自定义列与普通列一样可调序、排序、筛选、导出；其值存储在报表的 `customData`（学生身份证 → 字段值），查看页单元格直接编辑、立即持久化，删除列时自动清理遗留数据，复制报表时一并复制。

* **查看器（类 Excel）**：
  * 实时匹配：行数据按名单顺序从各 store 读取（学生已不在系统 → ⚠ 标记；姓名重名 → 下拉切换绑定）；姓名列若已选 `basic:姓名` 表头则自动隐藏固定姓名列，避免重复；
  * **排序**：点击表头弹出排序面板，**排序方式由用户现场选择**（自动按字段类型 / 数值 / 字典序 / 中文拼音首字母音序）并选方向（升序 ▲ / 降序 ▼），应用后生效；已排序列表头显示类型角标。设计器里的"数值/字典序/拼音"徽标仅为默认建议，不影响查看页自由切换；
  * **筛选**：每列表头 ▾ 弹出值勾选面板（可搜索值、全选/清空），多列 AND 叠加，空值显示"（空）"；
  * 工具栏：姓名搜索（拼音首字母）、复制文本（制表符分隔，方便粘贴打印）、**导出 Excel**（标题行 + 表头 + 数据）、编辑 / 返回。

* **字段注册表设计**：`utils/fieldRegistry.ts` 集中定义全部可引用字段，key 形如 `basic:姓名` / `family:人均年收入` / `club:负责老师` / `dorm:楼名` / `ss:是否有社保卡` / `hyg:所属小组` / `grade:{考试id}:{科目|总分|平均分|班排名|年级排名}`；`resolveFieldValue(key, ctx)` 按 key 前缀分发实时取值（成绩/家庭成员为动态实例字段，考试或成员删除后该列自动解析为空）。宿舍取值链：床位 → 房间（楼层/房间号）→ 楼栋（楼名）。

* **存储**：`csms_report_v1` = `{ reports: Report[] }`，报表仅存表头快照（key/label/module/sortType）与学生名单（身份证数组），**不存行值**；已纳入全局备份/恢复/重置（AppHeader 导入备份/重置后自动刷新报表 store）。

* **验证**：`node scripts/test-report.cjs`（`npm run test:report`，43 项断言，全部使用虚构学生数据：排序三类型/空值恒排后、字段注册表、七模块取值解析、名单匹配/重名/未匹配、文本导出/重复 key 检测）全部通过；本机另用 45 人备份做导入实测，全字段解析零异常、名单匹配 100%、身份证唯一。

### 5.10 考勤管理（attendance，2026-10-13 新增，1.10.0 重构）

面向班主任每日考勤工作痛点：晨午检逐人登记繁琐、请假记录难追、月末出勤统计费时、期末评价需可追溯的出勤依据。模块设计为**"只记异常"**——全班默认出勤，仅标记迟到 / 早退 / 请假 / 旷课 / 公假等异常学生；1.10.0 起请假记录会**自动写进每日登记与月度汇总**，不用再两头各记一遍。

* **每日登记**：日期 ‹ › 切换 + 「今天」；状态下拉（出勤 / 迟到 / 早退 / 事假 / 病假 / 旷课 / 公假）+ 备注；「沿用上一天」「一键全部出勤」（带确认，防误触）、「只看异常」与状态筛选、勾选多人批量标记。
  * **登记上课日**：顶部「登记为上课日 / 撤销登记」明确这一天算不算上课日——周末、节假日不用登记，也就不会把出勤率算低；任何一次标记状态都会自动登记当天。
  * **请假自动落下**：请假区间内的学生当天自动记为事假/病假，姓名旁标「请假中 · 剩 N 天」，备注显示请假原因（自动，不可改）。
  * **覆盖与回退**：学生当天返校，直接把状态改成「出勤」（或其他）即视为覆盖，行内标「已覆盖」，右侧「跟随请假」一键撤回手动标记、恢复按请假计算；覆盖行的备注框是空的手动备注，请假原因另作只读提示，不会被误写进记录。
* **请假管理**：分组筛选（全部 / 请假中 / 待生效 / 已结束）并显示各自人数；**标签角标只统计「今天仍在请假中」的人**（不是历史总条数）。列表显示类型、状态、区间、天数、原因/备注，支持编辑、**销假**（填实际返校日，当天起算出勤，提前返校不必改原区间）、**+1 天续假**、删除（自绘确认）。
  * 新增/编辑弹窗只有一个学生输入框：点上去直接列出学生，继续打字即筛选（支持拼音首字母，如 `dx` 找到东雪婷），↑↓ / Enter / Esc 与一键清空；已有未结束请假的学生会带提示标签。
  * 保存前做**区间冲突检测**：同一学生与未结束请假重叠时给出提示，避免一人两套请假打架；新增请假时还会清掉区间内已存在的同学生「事假/病假」手动记录（出勤、迟到、旷课等手动标记保留）。
  * 「导出请假台账」按当前筛选导出 Excel（姓名 / 类型 / 起止 / 实际返校 / 天数 / 原因 / 备注 / 状态）。
* **月度汇总**：年月切换；顶部提示「登记 N 天」或「旧口径」，统计条给出应出勤天数、平均出勤率、异常合计、请假学生人数与总天数；表头支持排序（中文按拼音）、列冻结（默认冻结序号+姓名，📌 可切换）、只看有异常、姓名搜索；**点任意一行下钻逐日明细**（可勾选「显示全部日期」看含出勤的完整日历），并提示「有 N 条记录不在登记日上」。
* **统计口径（1.10.0 起）**：
  * **应出勤** = 该月已登记的上课日天数（全班同一天数），出勤率 = 出勤 ÷ 应出勤；
  * 请假区间内的每一天按**有效状态**计入事假/病假（周末也计），另单列「请假天数（含周末）」供上交材料说明，不影响出勤率分母；
  * 手动标记优先于请假（当天返校标出勤即算出勤）；
  * **旧月份兼容**：某月一天都没登记过上课日时自动回退旧口径（应出勤 = 该月有记录的日子），历史导出的数字不变。
* **导出**：月度汇总 Excel 前 11 列与原模板一致（序号/姓名/出勤/迟到/早退/事假/病假/旷课/公假/应出勤/出勤率），末尾追加「异常次数」「请假天数(含周末)」，合计行补齐出勤、异常、请假；逐日明细按有效状态输出，新增「来源（请假自动/手动标记）」与请假说明列。
* **数据模型**：`AttendanceRecord { id, date, idNumber, name, status, remark }`（"出勤"不落记录，记录存在即异常，除非是覆盖请假的出勤）；`LeaveRecord { id, idNumber, name, startDate, endDate, returnDate?, type, reason, remark, createdAt? }`；`AttendanceData { records, leaves, days? }`。全系统以**学籍号=身份证号码**关联学生库，改名后自动同步姓名。
* **存储**：`csms_attendance_v1` = `{ records, leaves, days }`，走 `saveModuleData/loadModuleData`，自动纳入全局备份/恢复/重置；本轮只加可选字段，**未升数据版本**，旧数据直接可用。

### 5.11 奖状管理（award，2026-11-22 新增）

面向班主任/德育处的**批量奖状工具**：模板排版 + 批次名单 + 批量填词 + 打印与 PDF，等价于 Word 邮件合并，但全部在浏览器内完成。

* **奖状批次（列表）**：每建一个批次即一次打印任务，卡片显示张数 / 已打印 / 模板 / 更新时间；支持新建、打开、复制（名单沿用、打印记录清零）、删除。批次内保存 `defaults`（荣誉称号/名次/评语/鼓励语/颁发单位/落款日期），供批量生成与新增学生自动套用；**颁发单位默认留空**（避免预填值占住「只填空」的位置），落款日期默认当天。
* **模板管理**：`AwardTemplateEditor` 提供类 Word 的所见即所得画布。
  * 8 个规范占位词：**获奖人、荣誉称号、名次、评语、鼓励语、颁发单位、落款日期、班级**；名称容错——`姓名/学生姓名/受奖人`→获奖人，`称号/奖项名称/荣誉`→荣誉称号，`等次/奖项/奖级/等级`→名次，`颁奖词/评价/事迹`→评语，`寄语/赠言/勉励`→鼓励语，`发证单位/授予单位/学校/单位`→颁发单位，`日期/颁发日期/落款`→落款日期，`年级班级/所在班级`→班级（`resolveFieldKey`）。
  * 放置方式：左栏点占位词即放到版面（未放置显示「＋」，已放置高亮），可再加**固定文字**（如「奖 状」标题）。
  * 排版：画布按 mm 绝对定位，鼠标拖动移动、右下手柄改宽高，属性面板可精确输入 X/Y/宽/高（mm）、字号（pt）、字体、对齐、颜色、粗体/斜体、行高、字间距、**首行缩进**（单位字符，按当前字号换算；评语默认 2 字符、其余默认 0，旧模板打开时自动补齐），支持水平居中；显示 10mm 网格与底图，缩放 30%–100%。
  * 画布可读性：元素框为「深色虚线 + 白色外圈」双色描边，白底与花底上都看得清；悬停实线蓝框，选中 2px 蓝框 + 白圈 + 蓝色雾圈 + 白底蓝边手柄。描边、手柄、网格线、信息条按 `1/zoom`（CSS 变量 `--az`）补偿，30%/45%/60%/80%/100% 下屏幕粗细一致。工具栏「辅助框」开关可隐藏全部元素框只看真实版面（选中元素仍保留），画布左下角信息条显示「元素名　X/Y　宽×高mm」，元素文字按颜色明暗自动加白晕或深晕。
  * 字体：16 款分两组——标准（宋体/黑体/楷体/仿宋/微软雅黑/等线/幼圆），书法艺术（华文行楷/华文新魏/华文隶书/隶书/华文楷体/方正舒体/方正姚体/华文琥珀/华文彩云）；属性面板给字体样张（按当前字号与颜色渲染）、6 个「书法速选」和自定义字体名输入（装了草书字体后填字体名即可，缺失自动回退楷体）。新建模板时荣誉称号默认华文行楷 30pt。
  * 纸张：A4 横/A4 竖/A5 横/A5 竖/A3 横/B5 横 预设，或直接输入宽高 mm；改尺寸时已有元素按比例缩放（字号按较小比例同步缩放），避免整版跑位。
  * 底图：上传奖状底图自动压缩为 dataURL（最长边 1400px、JPEG 0.78，>650KB 再压到 1000px/0.62），仅用于预览对齐，可调透明度；**打印与 PDF 自动剔除底图**，只印白底黑字，不会把模板花纹印出来。
* **批次详情（名单与填词）**：
  * 添加获奖人：顶部输入姓名/拼音首字母/学籍号快速添加（`matchQuery`，如 `zs`→张三）；「按班级添加」支持年级/班级筛选、多选、全选，**允许同一学生重复添加**（一人可凭班委、优秀学生、体育/艺术等不同奖项获多张），已在名单的学生标注「已在本批次 N 条」但仍可勾选，并可本次指定荣誉称号/名次；「添加家长/其他」手填姓名与类型（家长/其他）并可选择称谓，不关联学生、班级留空。
  * **称谓**：打印与预览中获奖人自动带身份并加中文冒号——学生「张三同学：」，家长按所选称谓显示「张三先生：/ 张三女士：」（也可选通用「张三家长：」），无称谓的「其他」类型只写姓名（不加冒号）；称谓在添加弹窗、编辑单张里可改（切换类型时自动清掉不合适称谓）。名单表格与 Excel 导出仍只写姓名，便于核对。
  * 名单表格：序号、获奖人（备注※、类型徽标、同人多张时显示「N张」）、班级、荣誉称号、名次、完整度（已填/8）、打印次数、编辑/预览/上移/下移/删除；缺获奖人整行标红。
  * **名单不分页**：整批一次显示到底（名单通常几十条，全量渲染无压力），底部只保留「共 N 条 + 当前排序状态」统计条与「清空名单」。
  * **表头排序**：获奖人 / 类型 / 班级 / 荣誉称号 / 名次 / 完整度 / 打印 七列表头带排序按钮，点一次升序、再点降序、第三次取消（回到名单原始顺序）；中文按拼音（`Intl.Collator('zh-CN',{numeric:true})`，名次里的数字按数值比较），# 列与打印顺序（全部/仅未打印/指定范围）同步跟随。
  * **长按 # 拖动排序**：按住「#」列序号约 0.3 秒后上下拖动即可整行重排（仅 # 列可拖，`pointerdown.stop` 隔离事件冒泡；移动超过 8px 自动取消以防误触）；拖动时源行半透明、目标位置显示蓝色插入线，松手一次落盘。已按表头排序或处于搜索筛选时不支持拖动（避免与筛后行号错位），会提示先取消。
  * **荣誉称号行内编辑**：点单元格文字即变输入框（自动全选现有称号），回车或点别处保存、Esc 取消，改动立即写回并提示；批量改称号不必再逐条开编辑弹窗。编辑态用「不可见占位保持原宽 + 输入框绝对定位覆盖」，**点击前后列宽与其它列位置零位移**。
  * **批量导入称号**：点「批量导入称号」弹窗粘贴名单，一行一条「姓名 荣誉称号」；姓名与称号之间支持空格、全角空格、Tab、逗号（, ，）、顿号、分号、冒号、竖线、间隔号，自动忽略行首序号（`1.` / `1 `）与 Excel 复制带出的引号，空行与 `#` 注释跳过。弹窗实时预览「识别 N 行 / 可导入 N 条（更新 X 条 · 新增 Y 张）/ 格式问题」，并列出名单外新增的姓名。**姓名不在批次名单也照常导入**——命中名单的行只改荣誉称号（同名多张按名单顺序依次分配）；名单外的姓名（家长、其他颁奖对象）按「其他」类型新建奖状并写入称号，学生库中若存在唯一同名同姓学生则自动带班级/学号并按「学生」类型；某生原有张数用完时多出的行同样追加新奖状。一次落盘，其它字段（评语、名次等）不动。解析与匹配逻辑在 `utils/honorImport.ts`（`parseHonorImportText` / `matchHonorImport`），新增条目由 `store.bulkAddHonorItems` 落库。弹窗内还提供「**名单外的姓名按：自动 / 学生 / 家长 / 其他**」默认类型选择（选家长/其他可统一设称谓：家长 / 先生 / 女士 / 不写），导入一整批家长或来宾时无需逐条改类型；「自动」= 学生库唯一同名按学生带班级，否则按其他。
  * 编辑单张：8 个占位词表单 + 类型 + 备注（不打印），可从学生名单重新选取（自动带班级）；批量填充：一次填写多个字段，可选「只填空不覆盖」「同时保存为批次默认值」。**「只填空」的判定口径**是「手填过的值才跳过」——系统预填的批次默认值（默认颁发单位、当天日期）不算已填，因此批量填的颁发单位、落款日期能正常写进去，同时不会覆盖逐张改过的内容。
  * **名单导出 Excel**：13 列（序号/获奖人/类型/班级/荣誉称号/名次/评语/鼓励语/颁发单位/落款日期/已打印次数/最近打印时间/备注）。
* **打印管理**：打印面板提供预览网格与 3 种范围——**全部 / 指定范围（起止序号）/ 仅未打印（补打）**（名单不再分页，故不提供「当前页」）；按钮为「在新窗口预览」「导出 PDF（矢量）」「直接打印」。
  * 打印：`window.open('', '_blank')` 写入完整文档，`@page{size:Wmm Hmm;margin:0}`，一张一页，字体就绪后自动唤起打印对话框；打印后按张累计 `printedCount` 与 `lastPrintedAt`，批次记录 `lastPrint{mode,from,to,at}`。
  * **矢量 PDF（1.8.4）**：桌面版（安装/便携 exe）走 Electron 主进程 `printToPDF`——`preload.cjs` 暴露 `window.csmsDesktop.exportAwardPdf`，渲染进程把打印文档 HTML 交给主进程，主进程开隐藏窗口加载、等 `document.fonts.ready` 后 `printToPDF({printBackground:false, preferCSSPageSize:true, margins:0})` 写盘，得到**文字可选中、无位图、体积小**的 PDF（实测 20 页 105 KB，`/Subtype /Image` 为 0）。
  * **网页版**：浏览器不允许网页直接生成矢量 PDF，点「导出 PDF（矢量）」弹出引导弹窗，引导在打印对话框选「另存为 PDF」（同时保留「下载图片版 PDF（备用）」）；打印窗口另加一行只在屏幕显示的黄色提示条，`@media print` 隐藏。
  * 分页用 `.aw-page{break-before:page}` + 首页 `aw-first` 豁免，不在内联样式里写分页（否则会压过覆盖规则、整册多出一张空白页）。图片版通道 `html2canvas + jsPDF` 保留作网页版备用。
* **实现要点**：渲染统一走 `utils/awardRender.ts` 的 `fieldStyle/renderPageHtml/renderPrintDocument`（mm 坐标 + pt 字号内联样式，HTML 属性已转义，避免字体族引号截断 style）；存储键 `csms_award_v1`，已自动纳入备份/恢复/重置与服务端 state 同步。
* **界面截图**：见仓库根目录 `screenshots/`（首页、学生基础信息、成绩图表、社保卡管理、手机端两页）。



***

## 6. Excel 导入 / 导出工具函数



| 模块   | 文件                                            | 函数                                                                                                           |
| ---- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 基础信息 | `modules/basic-info/utils/basicInfoExcel.ts`  | `exportBasicInfoTemplate` / `importBasicInfoExcel`                                                           |
| 困难认定 | `src/utils/excelIO.ts`                        | `exportExcel` / `exportFamilyInfo`(已停用) / `saveJSON` / `loadJSON` / `importExcel`(已停用) / `importFamily`(已停用) |
| 困难认定 | `src/utils/exportFile.ts`                     | `renderTemplateHTML` / `exportWord` / `exportPDF`                                                            |
| 成绩   | `modules/grade/utils/gradeExport.ts`          | `exportExamExcel` / `importExamExcel` / `exportTemplate`                                                     |
| 选社团  | `modules/club/utils/clubExport.ts`            | `importClubsExcel` / `exportClubTemplate` / `exportRoster` / `exportSelectionTable` / `importSelectionTable` |
| 宿舍   | `modules/dorm/utils/dormExport.ts`            | `exportDormExcel` / `exportTemplate` / `importDormExcel`                                                     |
| 社保卡  | `modules/social-security/utils/cardExport.ts` | `exportCardsExcel`(ZIP) / `exportCardsEmbeddedExcel`(DISPIMG 单文件) / `importCardsExcel`(ZIP 或 xlsx)               |
| 卫生值日 | `modules/hygiene/utils/hygieneExport.ts`      | `exportDutyExcel` / `exportAllDutiesExcel` / `dutyToText` / `printDuty` / `printDutyDetail` / `printAllDuties` / `exportDutyGroupRosterExcel` / `printDutyGroupRoster`（小组名单按负责区域分块、组别合并） |
| 卫生值日 | `modules/hygiene/utils/hygieneAlloc.ts`       | `computeAlloc` / `resolveWholeCategory` / `slotsOf` / `parseJobs` / `applyAreaJobs`（纯函数分配算法）           |
| 卫生值日 | `modules/hygiene/utils/hygieneRound.ts`       | `buildRound`（轮次序列纯函数：单序列/双序列轮换，无日期）                                                   |
| 公共   | `shared/utils/tableSort.ts`                   | `compareValues` / `sortByState` / `isEmptyCell`（全站统一排序规则：number / text / pinyin，空值恒排后、稳定排序） |
| 公共   | `shared/composables/useTableSort.ts`          | `sort` / `toggle` / `dirOf` / `apply`（表头三态排序 + `storageKey` 记忆）                                     |
| 公共   | `shared/composables/useColumnFilters.ts`      | `filters` / `options()` / `passes` / `apply`（列筛选，选项带行数统计，本列不参与自身计数）                     |
| 公共   | `shared/components/common/FrozenTh.vue`       | 表头单元格：`sortable` + `sortDir` + `@sort` + `#filter` 插槽 + 📌 冻结边界                                    |
| 报表填报 | `modules/report/utils/fieldRegistry.ts`      | `STATIC_FIELDS` / `buildGradeFields` / `resolveFieldValue`（字段注册表 + 统一取值）                    |
| 报表填报 | `modules/report/utils/reportSort.ts`         | `compareCell` / `inferSortType`（数值/字典序/拼音首字母三种排序纯函数）                                      |
| 报表填报 | `modules/report/utils/reportImport.ts`       | `parsePastedNames` / `matchNamesToStudents`（粘贴名单切割清洗 + 匹配）                                        |
| 报表填报 | `modules/report/utils/reportExport.ts`       | `exportReportExcel` / `reportToText` / `hasDuplicateKeys`                                                |



***

## 7. 常见开发任务指南

**新增一个学生字段：**



1. `shared/schema/studentSchema.ts` 的 `STUDENT_FIELD_DEFS` 加一条 `FieldDef`（英文 key + 中文 label + 分组），`STUDENT_LABEL_TO_KEY` / `STUDENT_FIELD_MAP` 自动生成；

2. `shared/types/student.ts` 的 `Student` 加对应英文可选字段；需要选项则加进 `shared/types/constant.ts`；

3. `BasicInfoPage.vue` 表格列 / 编辑弹窗加列（列头用 schema 的 label）；如需进基础信息表模板，同步更新 `basicInfoExcel.ts` 的 `STUDENT_HEADERS`。

**新增一个独立模块（★ 模块注册机制）：**



1. `src/modules/<name>/` 建页面 + `store/useXxxStore.ts`（setup 风格，init / CRUD / autosave 三件套，用 `saveModuleData/loadModuleData`；init 中接入 `shared/utils/migrate.ts` 的 `normalize*` 以兼容旧数据自动迁移）；

2. `shared/modules/registry.ts` 的 `MODULES` 追加一条元数据（路由 / 主导航 / 首页入口 / 全局刷新自动生效）；

3. `shared/types/constant.ts` 的 `STORAGE_KEYS` 加 key（备份 / 恢复 / 重置自动覆盖）。

**修改存储格式**：改 `shared/utils/storage.ts` 的 `saveStudentData` / `loadStudents` 与迁移函数（`migrateStudentV3toV4` / `normalize*`），并跑 `npm run verify:backup` 验证备份导入/导出/迁移。



***

## 8. 已知注意事项与坑

1. **存储为 v4-only（英文 key）**：`FamilyInfo` 是派生视图（不落存储），`students` 一维数组为唯一数据源；v3 中文 key 数据在读取时**自动迁移**为 v4（迁移后写回新 key 并删除旧 key，无需手工操作）；更早的 v2/legacy+difficulty 备份与旧 localStorage key 不再兼容。

1b. **卫生值日数据随全局备份**：`csms_hygiene_v1` 已纳入全局备份/恢复/重置；恢复后 AppHeader 通过模块注册表刷新全部 store（含卫生值日）。值日成员以身份证号码关联学生库，学生改名/改性别后可点「同步学生信息」刷新，删除学生不影响已生成值日表。

2. **基础信息表导入为 "替换" 语义**：导入会整体替换 students（家庭信息已并入其中；页面有确认提示）；社团 / 宿舍 / 成绩 / 社保卡等模块数据不受影响（仍按学籍号 / 姓名关联）。

3. **备份不含社保卡照片**：全局备份 JSON 只有卡片元数据；照片需用社保卡模块的 ZIP 导出单独备份（换浏览器 / 清缓存会丢照片）。

4. **银行数据是构建期产物**：原始数据放 `reference/bankBranches.txt`（只读，勿手改），由 `npm run gen:bank`（`npm run build` / `npm run dev` 前自动执行）生成 `public/data/bankBranches.index.json` 与 `public/data/bankBranches/p0..p15.txt`。**换了原始数据必须重新生成**（脚本会比对文件时间，源文件更新过才重建；强制重建加 `--force`）。缺这两类产物则银行搜索不可用。

5. **已删除旧兼容层**：`src/store/useStudentStore.ts`（re-export）、`src/types/`、`src/utils/storage.ts`、`src/utils/formatHelper.ts`、`scripts/make-clean-backup.*`、`scripts/patch-backup-class.mjs` 均已移除；`views/EditorPage.vue` 未挂路由。

6. **大库按需加载**：xlsx / jszip / chart.js / html2pdf 均为按需独立 chunk（导出、导入、图表分析时才加载），页面切换不再同步解析大库；html2pdf 单独超过 500KB 属预期。

7. **搜索支持拼音首字母**：学生姓名 / 班级 / 社团名等 8 处搜索均支持输入拼音首字母（如 `abdl` 匹配"阿不都拉"）。拼音库（pinyin-pro）独立 chunk 启动时预加载，未就绪时自动回退原文匹配，不影响搜索可用性。银行支行搜索仍为原文关键词匹配。

7. `getStudentStatus` 与 `extractBirthFromId` 只有一份实现（shared 版）：完整度 = 8 必填字段 + 至少 1 位家庭成员；出生日期返回 `YYYY-MM-DD`。

8. **5173 端口冲突**：若已有旧版本 dev server 占用 5173，新代码会启动在 5174；建议关闭旧实例重启，以新构建为准。

9. **报表行数据不落存储**：报表保存的是表头快照 + 学生名单；查看时的值全部实时匹配，因此"导出 Excel"前若模块数据有更新，先刷新页面/重进查看器即可获得最新值。

10. **成绩/家庭成员为动态实例字段**：设计器里"成绩管理"分组随当前考试动态生成（每场考试 科目/总分/平均分/班排名/年级排名）；考试删除后对应列解析为空，不影响报表其他列。



***

## 9. 构建信息

* 当前版本：**1.9.6**（`package.json` / `appVersion.ts` / `server.mjs` 三处同步维护，见 4.8 版本控制）。
* 图片编辑（1.9.6 起）：公共组件 `src/shared/components/ImageEditorDialog.vue`，社保卡大图预览与编辑弹窗共用。支持 90° 旋转、±15° 摆正、水平/垂直翻转、自由或按比例裁剪（银行卡 1.59 / 1:1 / 4:3）、亮度/对比度/饱和度/黑白、压缩档位（标准/高清/省空间/原尺寸）+ 画质滑杆，实时显示输出尺寸与体积。几何变换始终以「原图 + 累计参数」一次重绘，避免重复编码掉画质；预览用 CSS filter，导出在 canvas 像素上重算。裁剪框用归一化坐标，旋转/翻转时对框做坐标变换保留已选区域。
* 照片移除（1.9.6 起）：编辑弹窗点「移除」只置标记，提示“已标记移除，保存后生效”，可「撤销移除」；保存时才 `deletePhoto`，取消/关闭不产生写操作。
* 上传入口（1.9.6 起）：社保卡照片的上传 / 粘贴不再走旧的压缩预览弹窗，直接进入同一编辑器，裁剪、摆正、选档一次完成；取消则原照片不变。奖状底图仍用 `ImageCompressDialog`（只做尺寸/画质，不改内容）。
* 存储分层（1.9.5 起）：业务数据在 localStorage（每模块一条，含 savedAt/schemaVersion）；本地历史快照与图片（社保卡照片、奖状底图）在 IndexedDB。历史按「15 条 / 3MB」双上限裁剪，图片走 `/api/images` 增量同步（revision + 按 key 合并）。
* 备份：导出为 zip（`backup.json` + `images/`），含照片与底图；导入兼容旧版纯 JSON（图片需新版备份才有）。
* 零类型错误，约 8.9s。大库全部按需加载（不再随页面切换同步加载）：xlsx、jszip、chart.js/ScoreChart、html2pdf 均为独立 chunk，仅在点击导出/导入或切到图表分析时才加载；页面自身 chunk 均 ≤ 40KB。
* 页面切换已启用 keep-alive 缓存（切换不重建组件，消除切换卡顿）；社保卡照片改为并行加载。
* 应用图标：`public/favicon.ico`（16–256 共 6 尺寸）+ `public/favicon.png`（256px 备用），`index.html` 已引用；源图重生成脚本 `scripts/make-icon.py`（需 Pillow）。

* 部署：将 `dist/` 部署到任意静态服务器即可（hash 路由，无需服务端配置）。

***

## 11. Docker / NAS 部署（★ 跨浏览器持久化，2026-10-14 升级）

多阶段构建：`node:20-alpine` 构建静态资源 → **node 运行**（`server.mjs` 同时伺服静态与 `/api/state`、`/api/photos` 数据同步接口）。数据持久化在**挂载卷 `/data`**（`state.json` 业务数据 + `photos.json` 社保卡照片），任意浏览器/设备访问同一地址看到同一份数据——**跨浏览器自动同步，不再是各浏览器独立 localStorage**。

* 同步机制（前端 `shared/utils/serverSync.ts`，页面代码零感知）：
  * 服务器地址解析优先级：① URL 参数 `?server=http://NAS:8080`（临时，自动记忆，手机/平板直接访问很方便）→ ② 顶部栏「服务器设置」里配置的地址（**exe 安装版 / 便携版 / 任意静态页也能连 NAS 同步**）→ ③ 同源 /api（Docker 容器）→ ④ 探测失败即本地模式；
  * 启动/窗口聚焦/每 60s：从服务端拉取，**业务数据逐模块按 savedAt 版本合并**（服务端较新才覆盖本地，不覆盖本地新数据）；
  * 图片（社保卡照片 + 奖状底图）走 `/api/images`：客户端带 `revision` 拉取，版本一致时服务端只回 `{unchanged:true}`，不再每次聚焦都下载全部图片；本地保存后 8s 防抖推送**只发脏 key + 待删列表**，服务端按 key 合并并校验 `baseRevision`（冲突返回 409，客户端拉最新后重试一次）；
  * 图片删除必须显式声明（`deletes`），旧客户端只发 `map` 时服务端按并集处理、永不删除——避免新设备空库把云端照片清空；
  * 重置/导入备份后整库推送业务模块；**图片不走整库推送**，由备份导入时逐个 key 标记待推送；
  * 纯静态部署 / 双击本地打开（file://）：自动识别为"本地模式"，同步调用全部 no-op，零影响；顶部栏显示"☁ 云端已同步 / ◌ 本地模式"徽标，点「服务器设置」可填 NAS 地址转为云端模式。
* 构建与运行：
  ```
  docker build -t class-cicada:latest .
  # 运行（挂载命名卷，数据不随容器删除而丢失）：
  docker run -d -p 8080:80 -v csms-data:/data --name csms class-cicada:latest
  # 或指定本机目录：-v D:\csms-data:/data
  ```
  访问 `http://<NAS或主机IP>:8080`。NAS 上把镜像导入（`docker load -i 班知了-docker.tar`）后在 Container Manager / Docker 套件中创建容器，映射端口并挂载卷即可。
* 构建上下文（`error from sender: context canceled` 的根因）：`build-out/`（1.6GB 的测试现场与打包中间物）、`release/`、`android/`、`node_modules/`、`dist/` 等全部由 `.dockerignore` 排除，实际上下文约 **21MB**。**新增产物目录时要同步补 `.dockerignore`**，否则 buildx 会先把整个目录传给 daemon，又慢又容易在中途被掐断。`一键打包.bat` 会自动告警「哪些大目录没被排除」。
* 镜像导出：`docker build --load` 先落到本地镜像，再 `docker save` 成 tar（当前 Docker 29 为 OCI 布局，`docker load` 需 Docker 25+；老版本 Docker 请先在较新环境 `docker load` 再 `docker save` 转格式）。
* 服务端说明：`server.mjs` 纯 Node 内置模块、零 npm 依赖；`GET/PUT /api/state` 逐 key 按 `savedAt` 取新合并（原子写：临时文件 + rename）；`data:null` 表示删除；body 上限 state 20MB / photos 200MB；`/api/health` 健康检查（含版本号）；静态资源 SPA 回退 + 路径遍历防护；**已启用 CORS（`Access-Control-Allow-Origin: *`），exe / 静态页 / dev server 可跨域直连**。环境变量：`DATA_DIR`（默认 `/data`）、`PORT`（默认 80）。**版本控制（1.1.0 起）**：state/photos 文件顶层带 `schemaVersion` 与 `serverVersion` 头；PUT 请求 `schemaVersion` 高于当前 → 409 拒绝；写入前自动生成窗口化历史快照（见 4.9，state 文件级冷备 7 份 / photos 10 份），读取损坏自动从最近快照恢复。
* ⚠️ 多设备同时编辑同一模块时按"后写覆盖 + 不覆盖远端更新"合并（单班主任使用场景足够）；如团队协作需行级冲突解决，可再升级为 SQLite。

***

## 10. 打包独立运行 exe（Electron + NSIS）

* **最省事**：双击项目根目录的 `一键打包.bat`，按提示输入数字即可——`1` 桌面版 exe、`2` 安卓 APK、`3` 全量（exe + APK）、`4` Docker 镜像 tar、`5` 环境检查、`0` 退出；也可带参数直接执行，如 `一键打包.bat 3`。打包完成后按任意键关闭窗口，并自动打开产物目录。
* 入口：`electron/main.cjs`（CommonJS）——启动后自建 127.0.0.1 随机端口静态服务加载 `dist/`，再开 1440×900 窗口；数据仍走 localStorage / IndexedDB（存于 `%APPDATA%\student-difficulty-editor`，随 exe 迁移）。
* 命令：`npm run pack`（= `scripts\pack.cmd`，脚本内部先执行 `npm run build`），**完全离线**：`scripts/pack.cmd` 通过环境变量把工具链指向项目内 `build-tools/`，`build.electronDist` 复用 `node_modules/electron/dist`，全程不访问网络。
* 产物（`package.json` `win.target = ["portable","nsis"]`；`scripts\pack.cmd` 先把产物写到 `build-out\desktop`，成功后再复制回 `release/`，避免正在运行的 exe 锁住 `release\win-unpacked`）：
  * `release/班知了-<version>-安装版.exe` —— **推荐**。NSIS 安装器，双击安装后可自选目录、生成桌面/开始菜单快捷方式；安装完成后从安装目录运行，等价于 win-unpacked 目录版，启动最稳定。
  * `release/班知了-<version>-便携版.exe` —— 单文件便携（NSIS 自解压）。⚠️ **已知问题**：双击后 stub 每次把 ~107MB 应用解压到临时目录再启动，在部分机器（杀软实时扫描/系统负载高时）会卡在启动阶段打不开窗口；win-unpacked 目录版则一直正常。**双击打不开时请改用安装版**。
  * `release/班知了-<version>-绿色版.zip` —— 历史手工产物，当前脚本不再生成；需要时把 `release\win-unpacked` 整目录压缩即可（解压后双击里面的 `班知了.exe`，免安装）。
* `build-tools/`（约 42MB）：随项目分发的 winCodeSign / nsis / nsis-resources / 7zip 离线工具链（解压自 electron-builder 工具包，校验和与 `node_modules/app-builder-lib/out/toolsets/*.js` 一致）。换机器后无需再下载任何工具。
* 依赖：`electron` + `electron-builder`（devDependencies）；`vite.config.ts` 已设 `base: './'`（相对路径，兼容 file/静态服务）。
* ⚠️ 若 `build-tools/` 缺失（如从网盘同步/拷贝时被过滤），打包会退回联网下载工具链——GitHub 不通时会报 `ECONNRESET`。此时把 `%LOCALAPPDATA%\electron-builder\Cache\` 下 `winCodeSign-2.6.0` / `nsis-3.0.4.1` / `nsis-resources-3.4.1` / `7zip@1.0.0` 四个目录整个复制到项目 `build-tools\` 重建即可（7z 已解压，无需再解压）。
* ⚠️ 网盘同步目录坑：项目位于百度网盘同步目录时，electron-builder 收尾的 `win-unpacked.tmp → win-unpacked` rename 会被网盘客户端锁文件导致 `EPERM`。**`scripts\pack.cmd` 已内置规避**：桌面产物先输出到项目内 `build-out\desktop`（已在 `.gitignore`），成功后再复制到 `release/`；如需手工打包，可沿用同样策略：
  `npx electron-builder --win --config.directories.output=build-out\desktop`
  再把产物拷回项目 `release/` 即可。
* ⚠️ 安装版与便携版**打包前请勿手动修改 `release/win-unpacked`**；测试安装版时误启动 `Uninstall 班知了.exe` 会触发卸载，导致主程序资源被删、启动即退出。

***

## 12. 安卓客户端（APK，Capacitor 7，2026-11-26 新增）

同一套前端代码，外面套一层原生 WebView 壳（`android/` 工程由 Capacitor 生成），与 exe 一起维护、版本号同步（1.9.0 起）。

* 最省事：双击项目根目录 `一键打包.bat`，输入 `2`（或命令行 `一键打包.bat 2`）。
* 命令（三档，一个入口）：
  * `scripts\pack.cmd` 或 `scripts\pack.cmd desktop` —— 只打桌面 exe（前端构建 + portable + 安装版）；
  * `scripts\pack.cmd android` —— 只打 APK（前端构建 + `cap sync` + Gradle `assembleRelease`）；
  * `scripts\pack.cmd all` —— **全量**：前端只构建一次，先打桌面 exe，再打 APK；
  * `npm run pack:android` —— 等价于 `pack.cmd android`。
* 环境要求：JDK 21（`JAVA_HOME`）、Android SDK（`ANDROID_HOME`，需 `platforms/android-35`、`build-tools`、`platform-tools`）。脚本先读环境变量，其次读 `android\local.properties` 里的 `sdk.dir`；本机私有路径可写在 `scripts\pack.local.ps1`（已忽略入库，定义 `$LocalJavaHome` / `$LocalSdk` / `$LocalGradle`），这样换机器不用改脚本。
* 产物：`release\android\班知了-<version>.apk`（约 5 MB，minSdk 23 / targetSdk 35，包名 `com.cmsms.classmanager`）。
* 签名：自签证书 `android\app\csms-release.jks`（别名 `csms`），口令与路径在 `android\keystore.properties`（Gradle 自动读取；该文件缺失时 release 不签名）。**升级安装必须用同一份 keystore**，否则 Android 会拒绝覆盖安装，需要先卸载旧版（会丢本机数据，请先导出备份）。
* Gradle 依赖走国内镜像：`android/build.gradle` 已加阿里云 Maven 镜像（失败自动回退 google()/mavenCentral()）；`gradle-wrapper.properties` 指向腾讯云 Gradle 发行版镜像。本机若已解压 Gradle 发行版，可在 `scripts\pack.local.ps1` 里把 `$LocalGradle` 指到 `gradle.bat`，打包脚本会直接复用，不再走 wrapper 下载。
* 安卓端与桌面版的差异（均已适配，`MainActivity.java` + `src/shared/utils/nativeShell.ts`）：
  * 下载类按钮（Excel / 图片 / 图片版 PDF / 备份 zip）→ 写入手机「下载/班知了」目录，顶部提示保存文件名；Android 10+ 免存储权限，9 及以下写应用目录并弹「打开方式」；
  * 打印类按钮（奖状、卫生值日表）→ 接管 `window.open`，把整册 HTML 交给系统打印服务（可「另存为 PDF」）；打印面板在安卓下隐藏「在新窗口预览」，导出按钮文案改为「存为 PDF」；
  * 返回键：先关弹窗 → 再退回上一级（批次详情→列表、模板编辑器→模板列表）→ 到首页后才退到后台；
  * 状态栏配色跟随日间/夜间主题（`window.csmsNative.setTheme`）；
  * 学生照片支持系统相机（manifest 已声明 CAMERA）；固定字体缩放、禁手势缩放，避免表格被系统字体大小撑变形。
* 数据：安卓版数据存在手机本机（WebView localStorage + IndexedDB），与桌面版各自独立；跨设备迁移请用顶部「备份 / 导入备份」。
* 调试：`capacitor.config.json` 的 `android.webContentsDebuggingEnabled: true`，手机连电脑后 Chrome 打开 `chrome://inspect` 即可调试 WebView。

