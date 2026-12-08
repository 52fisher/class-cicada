# -*- coding: utf-8 -*-
"""
银行卡开户信息清洗脚本（班知了）

输入：reference/银行卡开户信息全（待清洗）.xlsx   （A列=银行名称，B列=行号，第1行表头）
输出：reference/银行卡开户信息（已清洗）.xlsx
      Sheet1 清洗结果  ：银行名称 | 行号（行号唯一、12 位）
      Sheet2 删除明细  ：原表行号 | 银行名称 | 行号（原值） | 删除原因 | 说明
      Sheet3 修复明细  ：原表行号 | 修复前 | 修复后 | 修复说明
      Sheet4 清洗报告  ：各项计数

规则：
  1) 行号去零宽字符/空白/全角数字/首尾标点后必须是 12 位数字，否则删除；
  2) 名称尾部残留「-行号」、重复的「银行银行」「股份有限公司股份有限公司」、
     网点后缀后多出的单个数字，属机械性脏数据，做确定性修复；
  3) 名称是纯地址（以 号/路/街/道/巷/村/镇/小区/大厦/广场 结尾且无机构名）→ 删除；
  4) 名称与行号所属银行矛盾（如 103 农行行号配「中国建设银行」名称）→ 删除；
  5) 测试户/占位户 → 删除；
  6) 同一行号出现多次 → 只保留最规范的一条（完整法人名优先、非缩写、非中心/部室、更长者优先）。

用法：
  python scripts/clean-bank-xlsx.py
  python scripts/clean-bank-xlsx.py --input xxx.xlsx --output yyy.xlsx
"""
import argparse
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

DEFAULT_IN = os.path.join("reference", "银行卡开户信息全（待清洗）.xlsx")
DEFAULT_OUT = os.path.join("reference", "银行卡开户信息（已清洗）.xlsx")

INVISIBLE = re.compile(r"[\u200b-\u200f\u2060\ufeff\s\u3000\-—–－]")
ADDRESS_END = re.compile(r"(号|路|街|道|巷|村|镇|乡|小区|大厦|广场|号楼)$")
REMARK_WORDS = re.compile(r"(不办转汇|暂不|仅办理|已撤|注销|停业|更名|迁址|撤并|不对外营业)")
SHORT_PREFIX = ("工行", "农行", "建行", "中行", "交行", "邮储", "招行", "中信", "光大",
                "华夏", "民生", "广发", "平安", "兴业", "浦发", "农商行")
BRANCH_END = ("支行", "分行", "分理处", "储蓄所", "营业部", "营业室", "营业所",
              "办事处", "分社", "信用社", "支局")
INST_WORDS = ("银行", "信用社", "信用合作联社", "信用联社", "农商行", "农商银行", "分社",
              "分理处", "储蓄所", "营业所", "支行", "分行", "营业部", "营业室",
              "办事处", "清算行", "代表处", "支局", "中心", "公司", "办理处", "部", "室")

# 支付系统行号前三位 → 该行名称必须包含的关键词（只用于校验国有大行/政策性银行/邮储）
FIXED_BANK = {
    "102": ["工商银行", "工行"],
    "103": ["农业银行", "农行"],
    "104": ["中国银行", "中行"],
    "105": ["建设银行", "建行"],
    "301": ["交通银行", "交行"],
    "302": ["中信银行", "中信"],
    "303": ["光大银行", "光大"],
    "304": ["华夏银行", "华夏"],
    "305": ["民生银行", "民生"],
    "306": ["广发银行", "广发"],
    "307": ["平安银行", "平安"],
    "308": ["招商银行", "招商"],
    "309": ["兴业银行", "兴业"],
    "310": ["浦发银行", "浦东发展银行", "浦发"],
    "311": ["恒丰银行", "恒丰"],
    "312": ["浙商银行", "浙商"],
    "201": ["国家开发银行", "国开行"],
    "202": ["进出口银行"],
    "203": ["农业发展银行", "农发行"],
    "403": ["邮政储蓄", "邮储"],
}

# 残缺的大行名称 → 规范名称（只做字符串首部的确定性替换）
NAME_FIXES = [
    ("中国工商银股份有限公司", "中国工商银行股份有限公司"),
    ("中国工商股份有限公司", "中国工商银行股份有限公司"),
    ("中国工商銀行股份有限公司", "中国工商银行股份有限公司"),
    ("中国工商銀", "中国工商银行"),
    ("中国农业银行股行股份有限公司", "中国农业银行股份有限公司"),
    ("中国农业银行行股份有限公司", "中国农业银行股份有限公司"),
    ("中国农业银股份有限公司", "中国农业银行股份有限公司"),
    ("中国农业股份有限公司", "中国农业银行股份有限公司"),
    ("中国建设银股份有限公司", "中国建设银行股份有限公司"),
    ("中国建设行股份有限公司", "中国建设银行股份有限公司"),
    ("中国建设股份有限公司", "中国建设银行股份有限公司"),
    ("中国建设银行月股份有限公司", "中国建设银行股份有限公司"),
    ("中国民生股份有限公司", "中国民生银行股份有限公司"),
    ("中国招商股份有限公司", "中国招商银行股份有限公司"),
    ("上海浦东发展银股份有限公司", "上海浦东发展银行股份有限公司"),
]


def norm_num(raw):
    """行号归一化：去零宽/空白/连字符、全角转半角、去首尾标点。"""
    s = "" if raw is None else str(raw)
    s = "".join(chr(ord(c) - 0xFEE0) if "０" <= c <= "９" else c for c in s)
    s = INVISIBLE.sub("", s)
    return s.strip("]）)？?【】[]、,，。；;'\"“”")


def clean_name(raw):
    """名称清洗与确定性修复，返回 (新名称, 修复说明列表)。"""
    name = "" if raw is None else str(raw).strip()
    fixes = []
    if not name:
        return name, fixes

    if "银行银行" in name:
        name = name.replace("银行银行", "银行")
        fixes.append("去除重复的「银行银行」")
    if "股份有限公司股份有限公司" in name:
        name = name.replace("股份有限公司股份有限公司", "股份有限公司")
        fixes.append("去除重复的「股份有限公司」")

    for bad, good in NAME_FIXES:
        if name.startswith(bad) and not name.startswith(good):
            rest = name[len(bad):]
            # “中国建设银股份有限公司行桐乡…” 补全后会出现两个“行”，只有补全产生的才清
            if rest.startswith("行") and good.endswith("股份有限公司"):
                rest = rest[1:]
                fixes.append("去掉「股份有限公司」后多余的「行」")
            name = good + rest
            fixes.append("补全银行名「%s」" % good.split("股份有限公司")[0])
            break

    # 名称尾部残留的 -行号
    tail = re.search(r"[-－—–]\s*(\d{8,20})$", name)
    if tail:
        name = name[: tail.start()].strip()
        fixes.append("去掉名称尾部残留的行号")

    # 网点后缀后多出的单个数字
    m = re.search(r"(%s)(\d{1,2})$" % "|".join(BRANCH_END), name)
    if m:
        name = name[: m.start(2)]
        fixes.append("去掉网点后缀后多余的数字")

    # 名称里残留的连字符（如「（清算中心--不对外）」、尾部「-」）
    # bankBranches.txt 用「名称-行号」分隔，名称内不能留 ASCII 连字符
    if "-" in name or "－" in name:
        before = name
        name = name.rstrip("-－—– 　")
        name = name.replace("--", "－").replace("-", "－")
        if name != before:
            fixes.append("名称内连字符改为全角「－」")

    return name, fixes


def is_address_only(name):
    """名称只写到地址（…路 / …号 / …镇），没有网点名 → 不可用。"""
    if not re.search(r"[\u4e00-\u9fa5]", name):
        return True
    if name.endswith(BRANCH_END + ("银行", "信用社", "信用联社", "公司", "中心", "清算行", "代表处", "营业所")):
        return False
    return bool(ADDRESS_END.search(name))


def bank_mismatch(name, num):
    if not re.fullmatch(r"\d{12}", num):
        return False
    family = FIXED_BANK.get(num[:3])
    if not family:
        return False
    if any(k in name for k in family):
        return False
    for p, keys in FIXED_BANK.items():
        if p != num[:3] and any(k in name for k in keys):
            return True
    return False


def score(name, num):
    """重复行号时给名称打分，分高者保留。"""
    s = 0
    if "股份有限公司" in name:
        s += 60
    if name.startswith("中国"):
        s += 30
    if name.endswith(BRANCH_END):
        s += 20
    if name.endswith(("中心", "部", "室")) and not name.endswith(("营业部", "营业室")):
        s -= 40
    if name.startswith(SHORT_PREFIX):
        s -= 80
    if REMARK_WORDS.search(name):
        s -= 150
    if "（原" in name or "(原" in name:
        s -= 10
    # 同一条名称里出现两次网点后缀，多半是两条记录粘连，重罚
    if sum(name.count(w) for w in ("支行", "分行", "分理处", "储蓄所", "营业部", "营业室",
                                   "营业所", "办事处", "分社", "支局")) >= 2:
        s -= 200
    return s + min(len(name), 40)


def read_rows(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    out = []
    for idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        name = row[0] if len(row) > 0 else None
        num = row[1] if len(row) > 1 else None
        if name is None and num is None:
            continue
        out.append((idx, "" if name is None else str(name).strip(),
                    "" if num is None else str(num).strip()))
    wb.close()
    return out


def style_sheet(ws, widths, nrows, ncols):
    header_fill = PatternFill("solid", fgColor="1F4E79")
    header_font = Font(bold=True, color="FFFFFF")
    for c in range(1, ncols + 1):
        cell = ws.cell(row=1, column=c)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[get_column_letter(c)].width = widths[c - 1]
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = "A1:%s%d" % (get_column_letter(ncols), max(nrows, 1))
    for r in range(2, nrows + 1):
        for c in range(1, ncols + 1):
            ws.cell(row=r, column=c).alignment = Alignment(vertical="center")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default=DEFAULT_IN, help="源 xlsx")
    ap.add_argument("--output", default=DEFAULT_OUT, help="输出 xlsx")
    args = ap.parse_args()
    if not os.path.exists(args.input):
        print("找不到输入文件：%s" % args.input)
        return 1

    rows = read_rows(args.input)
    total = len(rows)

    fixes = []          # (原表行, 原名, 新名, 说明)
    deleted = []        # (原表行, 名称, 原行号, 原因, 说明)
    kept = []           # (原表行, 名称, 行号)

    for idx, raw_name, raw_num in rows:
        name, fix_notes = clean_name(raw_name)
        num = norm_num(raw_num)
        if fix_notes:
            fixes.append((idx, raw_name, name, "；".join(fix_notes)))

        if not re.fullmatch(r"\d{12}", num):
            reason = "行号不是12位数字" if num else "行号为空"
            deleted.append((idx, name or raw_name, raw_num, reason, "清洗后=%r" % num))
            continue
        if not name:
            deleted.append((idx, raw_name, raw_num, "名称为空", ""))
            continue
        if is_address_only(name):
            deleted.append((idx, name, raw_num, "名称是地址、无网点名", ""))
            continue
        if re.search(r"(测试户|准生产|测试数据)", name):
            deleted.append((idx, name, raw_num, "测试户/占位户", ""))
            continue
        if bank_mismatch(name, num):
            deleted.append((idx, name, raw_num, "名称与行号所属银行不符", ""))
            continue
        kept.append((idx, name, num))

    # 去重：同一行号只保留最规范的一条
    groups = defaultdict(list)
    for item in kept:
        groups[item[2]].append(item)
    unique, dup_dropped = [], 0
    for num, items in groups.items():
        if len(items) == 1:
            unique.append(items[0])
            continue
        best = max(items, key=lambda t: (score(t[1], t[2]), -t[0]))
        unique.append(best)
        for it in items:
            if it is not best:
                dup_dropped += 1
                deleted.append((it[0], it[1], num, "行号重复",
                                "保留原表第 %d 行「%s」" % (best[0], best[1])))
    unique.sort(key=lambda t: t[0])

    # 只保留最终留在结果里的行的修复记录（被删除/去重掉的行不必展示）
    kept_ids = {u[0] for u in unique}
    fixes = [f for f in fixes if f[0] in kept_ids]

    # 写结果
    wb = openpyxl.Workbook()
    ws1 = wb.active
    ws1.title = "清洗结果"
    ws1.append(["银行名称", "行号"])
    for _, name, num in unique:
        ws1.append([name, num])
    style_sheet(ws1, [62, 18], len(unique) + 1, 2)
    for r in range(2, len(unique) + 2):
        ws1.cell(row=r, column=2).number_format = "@"

    ws2 = wb.create_sheet("删除明细")
    ws2.append(["原表行号", "银行名称", "行号（原值）", "删除原因", "说明"])
    for idx, name, num, reason, note in sorted(deleted, key=lambda t: t[0]):
        ws2.append([idx, name, num, reason, note])
    style_sheet(ws2, [10, 58, 20, 22, 46], len(deleted) + 1, 5)
    for r in range(2, len(deleted) + 2):
        ws2.cell(row=r, column=3).number_format = "@"

    ws3 = wb.create_sheet("修复明细")
    ws3.append(["原表行号", "修复前银行名称", "修复后银行名称", "修复说明"])
    for idx, before, after, note in sorted(fixes, key=lambda t: t[0]):
        ws3.append([idx, before, after, note])
    style_sheet(ws3, [10, 60, 60, 32], len(fixes) + 1, 4)

    ws4 = wb.create_sheet("清洗报告")
    ws4.append(["项目", "数值"])
    report = [
        ("源文件", os.path.basename(args.input)),
        ("生成时间", datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
        ("原始数据行", total),
        ("名称修复行", len(fixes)),
        ("删除行合计", len(deleted)),
        ("  行号不是12位数字", sum(1 for d in deleted if d[3] == "行号不是12位数字")),
        ("  行号为空", sum(1 for d in deleted if d[3] == "行号为空")),
        ("  名称为空", sum(1 for d in deleted if d[3] == "名称为空")),
        ("  名称是地址、无网点名", sum(1 for d in deleted if d[3] == "名称是地址、无网点名")),
        ("  测试户/占位户", sum(1 for d in deleted if d[3] == "测试户/占位户")),
        ("  名称与行号所属银行不符", sum(1 for d in deleted if d[3] == "名称与行号所属银行不符")),
        ("  行号重复（丢弃的冲突行）", dup_dropped),
        ("清洗后数据行", len(unique)),
        ("校验：清洗后+删除=原始", "通过" if len(unique) + len(deleted) == total else "不通过"),
        ("校验：清洗后行号唯一", "通过" if len({u[2] for u in unique}) == len(unique) else "不通过"),
        ("校验：清洗后行号均12位", "通过" if all(re.fullmatch(r"\d{12}", u[2]) for u in unique) else "不通过"),
    ]
    for k, v in report:
        ws4.append([k, v])
    style_sheet(ws4, [34, 44], len(report) + 1, 2)
    for r in range(2, len(report) + 2):
        ws4.cell(row=r, column=2).alignment = Alignment(horizontal="left")

    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    wb.save(args.output)

    print("原始数据行: %d" % total)
    print("名称修复: %d" % len(fixes))
    print("删除合计: %d" % len(deleted))
    for k, v in report[5:13]:
        print("  %-22s %s" % (k.strip(), v))
    print("清洗后数据行: %d" % len(unique))
    print("输出: %s" % args.output)
    return 0


if __name__ == "__main__":
    sys.exit(main())