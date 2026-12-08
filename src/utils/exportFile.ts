import type { Student } from '../shared/types/student'
import { calcPerCapitaIncome, escapeHtml, toLocalDateTimeString } from '../shared/utils/formatHelper'

/** 模板页面信息设置（学校名称/学年/学期/所在班级） */
export interface TemplateSettings {
  schoolName: string
  schoolYear: string
  semester: string
  className: string
}

/** 模板页面信息设置的存储key（独立于业务数据，不进入全局备份） */
const SETTINGS_KEY = 'csms_template_settings_v1'

/** 计算默认学年：今年-明年（如 2026-2027），可自定义 */
export function computeDefaultAcademicYear(): string {
  const y = new Date().getFullYear()
  return y + '-' + (y + 1)
}

/** 计算默认学期：8-12月为第一学期，3-7月为第二学期（1-2月归第二学期），可自定义 */
export function computeDefaultSemester(): string {
  const m = new Date().getMonth() + 1
  return (m >= 8 && m <= 12) ? '第一学期' : '第二学期'
}

/** 读取模板页面信息设置（未设置过的字段使用默认值：学年/学期自动计算，学校名称/所在班级为空） */
export function getTemplateSettings(): TemplateSettings {
  let saved: Partial<TemplateSettings> | null = null
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) saved = JSON.parse(raw)
  } catch { /* ignore */ }
  return {
    schoolName: String(saved?.schoolName || ''),
    schoolYear: String(saved?.schoolYear || '') || computeDefaultAcademicYear(),
    semester: String(saved?.semester || '') || computeDefaultSemester(),
    className: String(saved?.className || '')
  }
}

/** 保存模板页面信息设置 */
export function saveTemplateSettings(settings: TemplateSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({
    ...settings,
    savedAt: toLocalDateTimeString()
  }))
}

/**
 * 生成认定表单HTML字符串，预览、Word导出、PDF导出三处共用
 * 严格保持与原始模板一致：表格结构、列宽、行高、合并单元格
 * settings 缺省时使用 getTemplateSettings()（含默认学年/学期自动计算）
 */
export function renderTemplateHTML(student: Student, settings?: TemplateSettings): string {
  const perCapita = calcPerCapitaIncome(student)
  const gender = student.gender || ''
  const birthDate = student.birthDate || ''
  const ethnicity = student.ethnicity || ''
  const prevLevel = student.lastDifficultyLevel || ''
  const checkLevel = function(level: string) { return prevLevel === level ? '☑' : '□' }
  const appType = student.boardingStatus || ''
  const checkAppType = function() { return appType === '寄宿生' ? '☑义务教育阶段家庭经济困难生活补助' : '☑义务教育阶段家庭经济困难非寄宿生生活补助' }

  const st = settings || getTemplateSettings()
  const school = st.schoolName || ''
  const year = st.schoolYear || computeDefaultAcademicYear()
  const term = (st.semester || computeDefaultSemester()).replace(/学期$/, '') + ' 学期'
  const cls = st.className || ''

  const T0_COLS = [1.74,1.87,1.55,1.66,1.44,1.00,1.00,3.91,0.86,1.29,1.29,1.34]
  const T1_COLS = [1.74,6.53,1.00,4.91,0.86,1.29,1.29,1.34]

  let html = '<div class="template-preview doc-template">'
  html += '<p style="text-align:left;">附件2-2</p>'
  html += '<div class="title-line">' +
    (school ? escapeHtml(school) + '&nbsp;&nbsp;' : '') +
    escapeHtml(year) + '&nbsp;&nbsp;学年 ' + escapeHtml(term) +
    '师市家庭经济困难学生认定量化指标 （试行）</div>'
  html += '<p style="display: flex;justify-content: space-between;"><span>申请项目： ' + checkAppType() + '</span><span>所在年级、班级：' + escapeHtml(cls) + '</span></p>'

  // === Table 0 ===
  html += '<table style="table-layout:fixed;border-collapse:collapse;width:18.96cm;">'
  html += '<colgroup>'
  for (let ci = 0; ci < 12; ci++) html += '<col style="width:' + T0_COLS[ci] + 'cm;">'
  html += '</colgroup>'

  html += '<tr style="height:0.61cm;"><td colspan="12" class="section-header">学生基本信息</td></tr>'

  html += '<tr style="height:0.60cm;">' +
    '<td class="label">姓名</td>' +
    '<td colspan="2" class="data">' + escapeHtml(student.name || '') + '</td>' +
    '<td class="label">性别</td>' +
    '<td class="data">' + escapeHtml(gender) + '</td>' +
    '<td colspan="2" class="label">出生年月</td>' +
    '<td class="data">' + escapeHtml(birthDate) + '</td>' +
    '<td colspan="2" class="label">民族</td>' +
    '<td colspan="2" class="data">' + escapeHtml(ethnicity) + '</td></tr>'

  html += '<tr style="height:0.60cm;">' +
    '<td class="label">身份证号码</td>' +
    '<td colspan="4" class="data">' + escapeHtml(student.idNumber || '') + '</td>' +
    '<td colspan="2" class="label">监护人手机号码</td>' +
    '<td colspan="5" class="data">' + escapeHtml(student.guardianPhone || '') + '</td></tr>'

  html += '<tr style="height:0.60cm;">' +
    '<td class="label">详细通讯地址</td>' +
    '<td colspan="11" class="data">' + escapeHtml(student.address || '') + '</td></tr>'

  html += '<tr style="height:0.90cm;">' +
    '<td class="label">学校所在地</td>' +
    '<td colspan="2" class="data">☑团场学校</td>' +
    '<td class="label">寄宿生补助标准</td>' +
    '<td colspan="3" class="data">中学750元/学期</td>' +
    '<td class="label">非寄宿生补助标准</td>' +
    '<td colspan="4" class="data">中学375元/学期</td></tr>'

  html += '<tr style="height:0.60cm;"><td colspan="12" class="section-header">家庭基本信息 (共同居住、有抚养和赡养关系的家庭成员)</td></tr>'

  html += '<tr style="height:0.60cm;">' +
    '<td class="label">姓名</td>' +
    '<td class="label">年龄</td>' +
    '<td class="label">与学生关系</td>' +
    '<td colspan="3" class="label">工作（学习）单位</td>' +
    '<td class="label">职业</td>' +
    '<td class="label">年收入（元）</td>' +
    '<td colspan="4" class="label">健康状况</td></tr>'

  // 家庭成员8行
  for (let fi = 0; fi < 8; fi++) {
    const m = student.familyMembers[fi] || {} as Student['familyMembers'][number]
    const rh = fi < 7 ? 0.94 : 0.74
    html += '<tr style="height:' + rh + 'cm;">' +
      '<td class="data">' + escapeHtml(m.name || '') + '</td>' +
      '<td class="data">' + escapeHtml(m.age || '') + '</td>' +
      '<td class="data">' + escapeHtml(m.relation || '') + '</td>' +
      '<td colspan="3" class="data">' + escapeHtml(m.workUnit || '') + '</td>' +
      '<td class="data">' + escapeHtml(m.occupation || '') + '</td>' +
      '<td class="data">' + escapeHtml(m.annualIncome || '') + '</td>' +
      '<td colspan="4" class="data">' + escapeHtml(m.health || '') + '</td></tr>'
  }

  html += '<tr style="height:0.60cm;">' +
    '<td colspan="7" class="label">人均年收入</td>' +
    '<td colspan="5" class="data">' + perCapita + '</td></tr>'

  html += '<tr style="height:0.60cm;"><td colspan="12" class="section-header">上年度获得教育资助信息</td></tr>'

  html += '<tr style="height:0.60cm;"><td colspan="12" style="padding:4px 8px;;">获得资助的项目：' + escapeHtml(student.aidProject || '') + '&nbsp;&nbsp;&nbsp;&nbsp;获得资助的金额：' + escapeHtml(student.amount || '') + '元</td></tr>'

  html += '<tr style="height:0.60cm;"><td colspan="12" class="section-header">影响家庭经济状况有关信息</td></tr>'

  html += '<tr style="height:0.60cm;">' +
    '<td class="label">影响因素</td>' +
    '<td colspan="7" class="label">赋分说明</td>' +
    '<td class="label">总分值</td>' +
    '<td class="label">分值</td>' +
    '<td class="label">自评得分</td>' +
    '<td class="label">修正分值</td></tr>'

  // 家庭基本情况7行，c0 rowspan=7，c8 rowspan=7
  const basicRows = [
    ['家庭人均年收入9240-11340元', '10', '10'],
    ['11341-17010元', '10', '6'],
    ['17011-22680元', '10', '4'],
    ['22680元以上', '10', '0'],
    ['无车无房', '10', '10'],
    ['有车无房/无车有房', '10', '5'],
    ['有车有房', '10', '0'],
  ]
  for (let bi = 0; bi < basicRows.length; bi++) {
    html += '<tr style="height:0.64cm;">'
    if (bi === 0) html += '<td rowspan="7" class="label" style="vertical-align:middle;">家庭基本情况</td>'
    html += '<td colspan="7" class="data" style="text-align:center;">' + escapeHtml(basicRows[bi][0]) + '</td>'
    if (bi === 0) html += '<td rowspan="4" class="data" style="vertical-align:middle;">10</td>'
    if (bi === 4) html += '<td rowspan="3" class="data" style="vertical-align:middle;">10</td>'
    html += '<td class="data">' + escapeHtml(basicRows[bi][2]) + '</td>'
    html += '<td class="data"></td><td class="data"></td></tr>'
  }

  // 特殊群体类型
  html += '<tr style="height:1.44cm;">' +
    '<td class="label">特殊群体类型（13类）</td>' +
    '<td colspan="7" class="data" style="text-align:left;font-size:7.5pt;">口1.低保学生&nbsp;口2.特困救助学生&nbsp;口3.低保边缘学生&nbsp;口4.支出型困难家庭学生&nbsp;口5.其他低收入家庭学生&nbsp;口6.孤儿学生&nbsp;口7.事实无人抚养儿童&nbsp;口8.脱贫家庭学生&nbsp;口9.脱贫不稳定家庭学生&nbsp;口10.边缘易致贫家庭学生&nbsp;口11.突发严重困难家庭学生&nbsp;口12.残疾学生&nbsp;口 13.残疾人子女</td>' +
    '<td class="data">100</td>' +
    '<td class="data">100</td>' +
    '<td class="data"></td><td class="data"></td></tr>'

  // 其他特殊群体类型
  html += '<tr style="height:1.04cm;">' +
    '<td class="label">其他特殊群体类型</td>' +
    '<td colspan="7" class="data" style="text-align:center;">烈士子女或优抚对象子女</td>' +
    '<td class="data">100</td>' +
    '<td class="data">100</td>' +
    '<td class="data"></td><td class="data"></td></tr>'

  // 家庭突发状况4行，c0 rowspan=4，c8 rowspan=4
  const emergencyRows = [
    ['家庭遭受重大自然灾害、受灾严重一年内发生，造成的损失超过家庭当年总收入的50%', '10'],
    ['家庭遭受重大自然灾害、受灾严重一年以上或两年以内发生，造成的损失超过家庭当年总收入的50%', '5'],
    ['家庭遭受重大突发意外事件（不含自然灾害）一年内发生，造成父母双方（或实际抚养人）丧失劳动能力', '10'],
    ['家庭遭受重大突发意外事件（不含自然灾害）一年内发生，造成父母一方（或实际抚养人）丧失劳动能力', '5'],
  ]
  for (let ei = 0; ei < emergencyRows.length; ei++) {
    html += '<tr style="height:0.78cm;">'
    if (ei === 0) html += '<td rowspan="4" class="label" style="vertical-align:middle;">家庭突发状况</td>'
    html += '<td colspan="7" class="data" style="text-align:center;">' + escapeHtml(emergencyRows[ei][0]) + '</td>'
    if (ei === 0) html += '<td rowspan="4" class="data" style="vertical-align:middle;">10</td>'
    html += '<td class="data">' + escapeHtml(emergencyRows[ei][1]) + '</td>'
    html += '<td class="data"></td><td class="data"></td></tr>'
  }

  html += '</table>'

  html += '<div class="page-break-before" style="page-break-after:always;"></div>'

  // === Table 1 ===
  html += '<table style="table-layout:fixed;border-collapse:collapse;width:18.96cm;margin-top:-1px;">'
  html += '<colgroup>'
  for (let ci2 = 0; ci2 < 8; ci2++) html += '<col style="width:' + T1_COLS[ci2] + 'cm;">'
  html += '</colgroup>'

  html += '<tr style="height:0.60cm;"><td colspan="8" class="section-header">影响家庭经济状况有关信息（续）</td></tr>'

  html += '<tr style="height:0.60cm;">' +
    '<td class="label">影响因素</td>' +
    '<td colspan="3" class="label">赋分说明</td>' +
    '<td class="label">总分值</td>' +
    '<td class="label">分值</td>' +
    '<td class="label">自评得分</td>' +
    '<td class="label">修正分值</td></tr>'

  // 家庭成员健康状况4行，c0 rowspan=4，c4 rowspan=4
  const healthRows = [
    ['父母双方（或实际抚养人）均患重大疾病、慢性病或因年迈等原因丧失劳动能力', '10'],
    ['父母（或实际抚养人）其中一方患重大疾病、慢性病或因年迈等原因丧失劳动能力', '5'],
    ['学生本人患重大疾病或慢性病需常年服药', '10'],
    ['家庭需独立赡养或抚养的其他成员患重大疾病或患慢性病需常年服药', '10'],
  ]
  for (let hi = 0; hi < healthRows.length; hi++) {
    html += '<tr style="height:0.62cm;">'
    if (hi === 0) html += '<td rowspan="4" class="label" style="vertical-align:middle;">家庭成员健康状况（不含残疾）</td>'
    html += '<td colspan="3" class="data" style="text-align: center;">' + escapeHtml(healthRows[hi][0]) + '</td>'
    if (hi === 0) html += '<td rowspan="4" class="data" style="vertical-align:middle;">10</td>'
    html += '<td class="data">' + escapeHtml(healthRows[hi][1]) + '</td>'
    html += '<td class="data"></td><td class="data"></td></tr>'
  }

  // 赡养老人情况3行，c0 rowspan=3，c4 rowspan=3
  const elderlyRows = [
    ['独立赡养两位以上老人且老人长期患病或残疾的', '10'],
    ['独立赡养两位及以下老人且老人长期患病或残疾的', '5'],
    ['独立赡养老人且老人身体健康，无重大疾病或残疾', '0'],
  ]
  for (let ei2 = 0; ei2 < elderlyRows.length; ei2++) {
    html += '<tr style="height:0.64cm;">'
    if (ei2 === 0) html += '<td rowspan="3" class="label" style="vertical-align:middle;">赡养老人情况</td>'
    html += '<td colspan="3" class="data" style="text-align: center;">' + escapeHtml(elderlyRows[ei2][0]) + '</td>'
    if (ei2 === 0) html += '<td rowspan="3" class="data" style="vertical-align:middle;">10</td>'
    html += '<td class="data">' + escapeHtml(elderlyRows[ei2][1]) + '</td>'
    html += '<td class="data"></td><td class="data"></td></tr>'
  }

  // 抚养子女情况2行，c0 rowspan=2，c4 rowspan=2
  const childrenRows = [
    ['抚养3人（含本人）及以上在校（园）就读', '10'],
    ['抚养2人（含本人）在校（园）就读', '5'],
  ]
  for (let chi = 0; chi < childrenRows.length; chi++) {
    html += '<tr style="height:0.64cm;">'
    if (chi === 0) html += '<td rowspan="2" class="label" style="vertical-align:middle;">抚养子女情况</td>'
    html += '<td colspan="3" class="data" style="text-align: center;">' + escapeHtml(childrenRows[chi][0]) + '</td>'
    if (chi === 0) html += '<td rowspan="2" class="data" style="vertical-align:middle;">10</td>'
    html += '<td class="data">' + escapeHtml(childrenRows[chi][1]) + '</td>'
    html += '<td class="data"></td><td class="data"></td></tr>'
  }

  // 单亲家庭
  html += '<tr style="height:0.64cm;">' +
    '<td class="label">单亲家庭</td>' +
    '<td colspan="3" class="data" style="text-align: center;">由父母其中一方或其他实际抚养人抚养</td>' +
    '<td class="data">5</td>' +
    '<td class="data">5</td>' +
    '<td class="data"></td><td class="data"></td></tr>'

  // 其他情况
  html += '<tr style="height:0.64cm;">' +
    '<td class="label">其他情况</td>' +
    '<td colspan="3" class="data" style="text-align: center;">具体描述：</td>' +
    '<td class="data">5</td>' +
    '<td class="data">0-5</td>' +
    '<td class="data"></td><td class="data"></td></tr>'

  // 扣分项6行，c0 rowspan=6，c4+c5 colspan=2
  const deductRows = [
    ['本人亲兄弟姐妹等在非普惠性民办学校就读的（含幼儿园）', '-20'],
    ['严重违反学校规章制度受学校处分的', '-100'],
    ['生活奢侈浪费，在校消费情况与其家庭经济困难状况不相符的其它高消费行为或不当消费行为的', '-20'],
    ['家中有注册公司、经商年收入15万以上的', '-20'],
    ['家庭负债用于投资、经营、购房、购车等非刚性支出使用的', '-10'],
    ['提供虚假佐证材料', '分数清零'],
  ]
  for (let di = 0; di < deductRows.length; di++) {
    const dh = di === 5 ? 0.60 : 0.64
    html += '<tr style="height:' + dh + 'cm;">'
    if (di === 0) html += '<td rowspan="6" class="label" style="vertical-align:middle;">扣分项</td>'
    html += '<td colspan="3" class="data" style="text-align: center;">' + escapeHtml(deductRows[di][0]) + '</td>'
    html += '<td colspan="2" class="data">' + escapeHtml(deductRows[di][1]) + '</td>'
    html += '<td class="data"></td><td class="data"></td></tr>'
  }

  // 实际总得分
  html += '<tr style="height:0.60cm;">' +
    '<td colspan="6" class="label">实际总得分</td>' +
    '<td class="data"></td><td class="data"></td></tr>'

  // 个人承诺
  html += '<tr style="height:2.82cm;">' +
    '<td class="label" style="vertical-align:middle;">个人承诺</td>' +
    '<td colspan="2" style="text-align:left;padding:4px 6px;">承诺内容：<br><br><br><br><br><br>（注：本人手工填写"本人承诺以上所填写资料真实，如有虚假，愿承担相应责任。"）</td>' +
    '<td class="label" style="vertical-align:middle;">学生本人（或监护人）签字</td>' +
    '<td colspan="4" class="data" style="vertical-align:bottom;">年&nbsp;&nbsp;月&nbsp;&nbsp;日</td></tr>'

  // 班级评议建议
  html += '<tr style="height:2.65cm;">' +
    '<td class="label" style="vertical-align:middle;">班级评议建议</td>' +
    '<td style="text-align:left;padding:4px 6px;">A．家庭经济特别困难&nbsp;□<br>B．家庭经济困难&nbsp;&nbsp;&nbsp;□<br>C．家庭经济一般困难&nbsp;□<br>D．家庭经济不困难&nbsp;&nbsp;□</td>' +
    '<td colspan="6" style="text-align:left;padding:4px 6px;">陈述理由：<br><br><br><br>评议小组组长签字：<br><br><center>年&nbsp;&nbsp;月&nbsp;&nbsp;日</center></td></tr>'

  // 年级意见
  html += '<tr style="height:2.79cm;">' +
    '<td class="label" style="vertical-align:middle;">年级意见</td>' +
    '<td colspan="7" style="text-align:left;padding:4px 6px;">经评议小组推荐、本年级认真审核后，<br>□同意评议小组意见。<br>□不同意评议小组意见。建议调整为：<br>调整理由：<br>年级组组长签字：<br><br><center>年&nbsp;&nbsp;月&nbsp;&nbsp;日</center></td></tr>'

  // 校级认定意见
  html += '<tr style="height:2.64cm;">' +
    '<td class="label" style="vertical-align:middle;">校级认定意见</td>' +
    '<td colspan="7" style="text-align:left;padding:4px 6px;">经学生所在年级提请，校级资助工作领导小组认真核实并公示&nbsp;&nbsp;&nbsp;个工作日后，<br>□同意年级组和评议小组意见。<br>□不同意年级组和评议小组意见。建议调整为：调整理由：<br>校长签字/章（加盖学校公章）：<br><br><br><center>年&nbsp;&nbsp;月&nbsp;&nbsp;日</center></td></tr>'

  // 上一学年评定档次
  html += '<tr style="height:0.89cm;">' +
    '<td colspan="8" style="padding:4px 6px;">上一学年评定档次： ' + checkLevel('特困') + '特困&nbsp;&nbsp;' + checkLevel('困难') + '困难&nbsp;&nbsp;' + checkLevel('一般困难') + '一般困难&nbsp;&nbsp;' + checkLevel('不困难') + '不困难（新生不勾选）</td></tr>'

  html += '</table>'
  html += '</div>'
  return html
}

/** 导出单个学生Word文档 */
export function exportWord(student: Student): void {
  const html = renderTemplateHTML(student)
  // Word CSS：@page设A4+精确页边距，table-layout:fixed保证列宽，不设overflow:hidden避免内容裁剪
  const wordCss = '@page{size:A4 portrait;margin:1.2cm 1.1cm 0cm 0.93cm;}' +
    'body{font-family:"宋体",SimSun,serif;margin:0;padding:0;}' +
    'div{page-break-after:always;}' +
    'table{table-layout:fixed;border-collapse:collapse;margin:0;}' +
    'td{border:1px solid #000;padding:1px 2px;font-size:7.5pt;vertical-align:middle;}' +
    '.section-header{background:#e8e8e8;font-weight:bold;text-align:center;}' +
    '.label{background:#f5f5f5;font-weight:600;text-align:center;}' +
    '.data{text-align:center;}' +
    'p{margin:3px 0;}' +
    '.title-line{text-align:center;font-size:7.5pt;font-weight:bold;margin:6px 0;}'
  const fullHtml = '<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"><title>' + escapeHtml(student.name) + '</title><style>' + wordCss + '</style></head><body>' + html + '</body></html>'
  const blob = new Blob(['\ufeff' + fullHtml], { type: 'application/msword' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = student.name + '_困难认定表.doc'
  a.click()
}

/** 导出单个学生PDF — 严格2页：Table1在第1页，Table2在第2页 */
export async function exportPDF(student: Student, renderArea: HTMLElement): Promise<void> {
  const html2pdf = (await import('html2pdf.js')).default
  // margin格式[上, 左, 下, 右]，单位mm，对应A4页边距：上1.2cm 下0 左1.1cm 右0.93cm
  const opt = {
    // margin: [12, 11, 0, 9.3],
    margin:[0,0,0,0],
    filename: student.name + '_困难认定表.pdf',
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
    pagebreak: { mode: ['css', 'legacy'], before: '.page-break-before' }
  }
  await html2pdf().set(opt).from(renderArea).save()
}
