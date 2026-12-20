# 班知了 · ClassCicada

**一个给班主任用的班级学生信息管理系统。** 学生名单、困难认定、成绩、社保卡、奖状、值日、考勤，都在一个页面里管完；数据默认只存在你自己的电脑上。

![Vue](https://img.shields.io/badge/Vue-3.4-42b883?logo=vue.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.3-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5-646cff?logo=vite&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-44-47848f?logo=electron&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-7-119eff?logo=capacitor&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)
![Platform](https://img.shields.io/badge/平台-Windows%20%7C%20Android%20%7C%20浏览器-lightgrey)

![首页](screenshots/01-首页.png)

---

## 这个项目解决什么

班主任手上的表格大多长这样：一份学生基础信息表、一份困难认定名单、一份成绩册、一叠社保卡复印件、一堆奖状。它们分散在十几个 Excel 和微信群文件里，改一处就要同步五六遍，学期末还要重新抄一遍。

班知了就做一件事：**让这些表共用一份学生名单。** 一次导入，各模块自动对上人；改一条记录，困难认定、成绩、社保卡、奖状全跟着变。没有账号、没有云端后台，打开就能用，关掉数据还在。

## 功能

| 模块 | 能做什么 |
| --- | --- |
| 首页仪表盘 | 学生总数、男女比例、保险与社保覆盖、各模块统计，点卡片直接进对应页面 |
| 学生基础信息 | 42–50 人规模名单；身份证、户籍、家长电话、寄宿状态、特殊标签；按拼音首字母搜索；表头排序与筛选、首列冻结；Excel 导入导出 |
| 困难认定 | 逐生认定与批量填充，家庭经济情况预测，认定结果按模板预览并导出；从基础信息编辑弹窗可直接跳转定位到该生的家庭信息栏 |
| 成绩管理 | 支持两种成绩表格式导入，按学号自动匹配；总分、平均分、班级/年级排名自动算；录入表可按学号/姓名/各科/总分/班排名排序，冻结姓名列、按班级筛选，录入时行序不跳动；图表分析含分数段分布、各科均分、及格率、学科均衡雷达图 |
| 选社团 | 社团名额与负责老师维护，未选学生随机分配，汇总表导入导出，支持同名多老师 |
| 宿舍管理 | 楼栋、房间、床位三级结构，入住分配与床位占用率；分配弹窗单框下拉选人（拼音首字母、已在住提示），床位图按住学生卡片拖拽即可换床/对调（可跨房间楼层），支持撤销与姓名定位 |
| 社保卡管理 | 卡号与开户行记录；内置 14.5 万条银行网点行号库，按银行筛选；卡面照片压缩、旋转、裁剪；支持导出带图 Excel（WPS `DISPIMG` 嵌入单元格） |
| 卫生值日 | 按轮次分组，值日表按组打印 |
| 考勤管理 | 每日登记（登记上课日、沿用上一天、只看异常、批量标记）；请假登记后自动落进每日与月度统计，支持销假、续假、台账导出；月度汇总可排序/冻结/点行下钻逐日明细 |
| 报表填报 | 自定义字段与报表模板，按名单批量取值导出 |
| 奖状管理 | 画布式模板编辑（占位词、字号、对齐、底图），批次管理，批量导入荣誉称号，整册打印或导出 PDF |
| 数据恢复 | 每次保存自动留快照（保留最近 15 份），误删可回滚；一键导出/导入 zip 备份，含照片与底图 |

## 应用截图

桌面端（1440×900）：

<img src="screenshots/02-学生基础信息.png" width="49%" alt="学生基础信息"> <img src="screenshots/03-成绩图表分析.png" width="49%" alt="成绩图表分析">

<img src="screenshots/04-社保卡管理.png" width="49%" alt="社保卡管理">

手机端（390×844）：

<img src="screenshots/05-手机端首页.png" width="32%" alt="手机端首页"> <img src="screenshots/06-手机端困难认定.png" width="32%" alt="手机端困难认定">

> 截图里的学生姓名、身份证号、卡号、电话全部是生成的虚构数据，不对应任何真实学生。

## 快速开始

需要 Node.js 20 或更高版本，浏览器用 Chrome / Edge 100 以上（打印、导出 PDF 依赖它们的排版能力）。

```bash
git clone https://github.com/52fisher/class-cicada.git
cd class-cicada
npm install
npm run dev      # 打开 http://localhost:5173
```

生产构建：

```bash
npm run build    # 产物在 dist/，纯静态，可直接丢到任意 Web 服务器
```

首次进入是空库。可以在「学生基础信息」页点「下载填写模板」，填好后再导入；也可以直接点「新增」手工录几个学生试用。

## 部署方式

| 方式 | 适合场景 | 怎么做 |
| --- | --- | --- |
| 浏览器本地版 | 自己电脑上用，不折腾 | `npm run build`，把 `dist/` 交给 Nginx / IIS 之类的静态服务器；或 `npm run preview` 临时预览 |
| 自托管同步版 | 办公室几台电脑、家用 NAS 共用一份数据 | `docker build -t class-cicada .`，`docker run -d -p 8080:80 -v csms-data:/data class-cicada`，浏览器访问 `http://<主机>:8080` |
| 桌面版 exe | 不想装 Node，双击就用 | `npm run pack` 打出便携版与安装版（Electron + NSIS） |
| 安卓 APK | 手机查名单、拍社保卡 | `npm run pack:android`（需要 JDK 21 + Android SDK） |

自托管版的数据落在挂载卷的 `/data` 里（`state.json` + 照片），换容器不丢；不配置服务器地址时，应用完全离线，浏览器本地存储就是唯一数据源。

## 自动打包发布（GitHub Actions）

不想在本机装一堆打包环境，可以把打包交给 GitHub。仓库里已经配好了两条流水线：

| 流水线 | 触发条件 | 做什么 |
| --- | --- | --- |
| `CI`（`.github/workflows/ci.yml`） | 推送 `main`、提交 PR、手动运行 | Node 22 + `npm ci` → 类型检查与构建 → 三个逻辑测试（连队/花名册/报表）→ 校验 `package.json`、`appVersion.ts`、`server.mjs` 三处版本号一致 |
| `Release`（`.github/workflows/release.yml`） | 推送 `v*` 标签、手动运行（可填标签名） | 打出全平台产物并创建 GitHub Release，自动附发布说明 |

打一个标签就能发版：

```bash
# 先把版本号改成一致（下面 4 处），再提交
git tag v1.10.0
git push origin v1.10.0
```

产物清单：

> GitHub 的 Release 资产名只保留英文数字（中文会被整段抹掉），所以发布出去的文件用 `ClassCicada-` 前缀；你本机 `npm run pack` 产出的仍是中文名。

| 文件 | 说明 |
| --- | --- |
| `ClassCicada-<版本>-portable.exe` | Windows 免安装，双击即用（Electron portable） |
| `ClassCicada-<版本>-setup.exe` | Windows 安装包（NSIS，带开始菜单与卸载） |
| `ClassCicada-<版本>-kylin-linux-x64.zip` | 银河麒麟 / Linux 离线包，解压后双击 `启动.sh`，监听 `127.0.0.1:8080` |
| `ClassCicada-<版本>-web.zip` | 纯静态站点，解压丢给 Nginx / IIS |
| `ClassCicada-<版本>-android.apk` | 安卓安装包；未配置签名时为 `-android-debug.apk` |

几点说明：

- **版本号四处同步**：`package.json`、`src/shared/utils/appVersion.ts` 的 `APP_VERSION`、`server.mjs` 的 `SERVER_VERSION`、README 的「版本」小节。标签必须等于 `v` + 版本号，否则 Release 会在第一步就失败拦下来。
- **安卓签名（可选）**：在仓库 Settings → Secrets and variables → Actions 里加 `ANDROID_KEYSTORE_BASE64`（keystore 的 base64）、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 四项，就会构建已签名的 release 包；不配则打 debug 包（能装能测，但签名不同，不能覆盖升级正式版）。
- **发布说明**：由 `scripts/release-notes.mjs` 从 `appVersion.ts` 的 `CHANGELOG` 自动生成，本地想看效果就 `npm run release:notes`。
- **麒麟版在 Windows runner 上交叉打包**（只下载 Linux 版 Node 运行时拼装），不需要 Linux 机器。
- **耗时**：Windows 任务约 8–15 分钟，安卓任务约 6–10 分钟，两个任务并行，最后合并发布。
- 仓库 Settings → Actions → General 的 Workflow permissions 保持默认的 *Read and write permissions*，Release 才有权限上传产物。

## 数据与备份

- **存储位置**：业务数据在浏览器 `localStorage`，照片与奖状底图在 `IndexedDB`，两者都只在本机。
- **快照**：每次保存自动生成窗口化快照，保留最近 15 份，在顶栏「数据恢复」里回滚。
- **备份**：顶栏「导出备份」生成 zip（含学生数据、各模块数据、照片、底图），「导入备份」可整包还原，也能读旧版 JSON 备份。
- **迁移电脑**：旧机器导出 zip → 新机器导入，即可完整搬走。

## 技术栈

Vue 3 + TypeScript + Vite，Pinia 管理各模块状态，Chart.js 画图表，SheetJS 处理 Excel，jsPDF / html2canvas 导出 PDF，idb-keyval 存图片，Electron 打桌面端，Capacitor 打安卓包。

```
src/
├─ shared/            公共层：类型、Schema、存储、导出工具、通用组件
│  ├─ schema/         字段注册表（中文表头 ↔ 英文 key）
│  ├─ modules/        模块注册表（导航、路由、统计卡片）
│  └─ utils/          storage / excel / imageCompress / serverSync …
├─ modules/           业务模块，每个模块自带 components / store / 页面
│  ├─ basic-info/     学生基础信息
│  ├─ difficulty/     困难认定
│  ├─ grade/          成绩管理
│  ├─ club/ dorm/ hygiene/ attendance/ social-security/ report/ award/
└─ components/        布局与通用业务组件
```

更细的架构说明、字段约定、模块扩展方式和踩过的坑，见 [MANUAL.md](MANUAL.md)。

## 隐私与合规

这个项目是按「数据不出本机」设计的：没有账号体系、没有埋点、没有第三方统计，默认不发起任何外部请求（银行行号库是构建期生成的本地静态文件）。

但它是给学生信息用的，有几件事必须说清楚：

- 仓库内**不含任何真实学生数据**。示例、测试、截图全部为虚构；`scripts/test-report.cjs` 用的也是构造数据。
- 学生姓名、身份证号、家长电话、家庭情况属于敏感个人信息。**不要把自己班的真实名单提交到公开仓库**，也不要随手把导出的备份发到群里。
- 若部署在公网或多人共用的服务器上，请自行加上访问控制（反向代理鉴权、内网限制），并在使用前按当地规定做告知与授权。
- 本项目按现状提供，不承诺合规性，也不对数据泄露、误删承担责任。

## 常见问题

**数据会被上传吗？**
不会。只有你在「服务器设置」里填了自建服务地址，数据才会同步到那台服务器；不填就是纯本地。

**换电脑/重装系统会丢数据吗？**
会，如果没备份。浏览器存储跟着浏览器走，清缓存、换浏览器都会看不到旧数据。定期「导出备份」，或部署自托管版。

**支持多个班级吗？**
当前一份数据对应一个班（年级 + 班级字段可填）。带多个班建议部署多份实例，或在导入前切换名单。

**打印奖状格式错乱、分页多出空白页？**
用 Chrome / Edge 打印，纸张选实际尺寸，边距设为「默认」，并在打印对话框里关掉「页眉和页脚」。模板里的坐标单位是毫米，缩放保持 100%。

**社保卡照片占空间太大？**
双击照片进编辑器，用「省空间」档（长边 800px）压一次，肉眼几乎看不出差别，体积能降到十分之一。

**手机上能用吗？**
可以。页面做了响应式，也可以打 APK 安装到安卓手机，导入导出走系统文件选择器。

## 开发

```bash
npm run dev            # 开发服务器
npm run build          # 类型检查 + 生产构建
npm run test:report    # 报表字段解析与名单匹配（43 项断言）
npm run test:alloc     # 社团分配
npm run test:roster    # 名单导入
npm run pack           # 桌面端打包
npm run pack:android   # 安卓打包
```

提交前请确保 `npm run build` 与三个测试脚本都通过。字段、存储格式变更时记得同步提升 `DATA_SCHEMA_VERSION`，版本号要同时改 `package.json`、`src/shared/utils/appVersion.ts`、`server.mjs`、`README.md` 四处。

## 版本

当前 **v1.10.0**。完整更新记录见 `src/shared/utils/appVersion.ts` 里的 `CHANGELOG`。

## 已知限制

- **单班使用**：一份数据对应一个教学班，没有多班切换、多用户和权限体系。多人同时编辑同一份数据时，以最后写入为准。
- **浏览器配额**：文字数据在 `localStorage`（通常 5–10 MB），照片和底图在 `IndexedDB`（配额大得多）。社保卡照片多时，建议统一压到 800px 档。
- **打印依赖浏览器**：排版按毫米计算，但分页由浏览器决定；不同浏览器、不同缩放比例下可能需要微调纸边距。
- **没有自动云备份**：需要异地容灾就自建同步服务，并定期导出 zip 存到别处。
- **Windows 打包为主**：桌面端目前只配了 Windows 的 exe 打包（NSIS），macOS / Linux 需自行调整 electron-builder 配置。

## 许可证

本项目基于 **MIT 许可证**开源，详见 [LICENSE](LICENSE)。你可以自由使用、修改、分发，包括商用，保留版权与许可声明即可。

需要说明的是，MIT 授权的是**代码**，不构成对任何学生数据的授权：仓库里没有任何真实学生信息，把本系统用于实际班级时，数据的收集、存储、使用仍需遵守《个人信息保护法》和当地教育主管部门的规定。