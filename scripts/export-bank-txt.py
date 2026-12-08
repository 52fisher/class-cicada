# -*- coding: utf-8 -*-
"""
把清洗后的开户行表导出成 bankBranches.txt（格式：支行全名-12位行号，一行一条）
用法：python scripts/export-bank-txt.py [--input xlsx] [--output txt] [--sheet 清洗结果]
"""
import argparse
import os
import sys

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_IN = os.path.join(ROOT, 'reference', '银行卡开户信息（已清洗）.xlsx')
DEFAULT_OUT = os.path.join(ROOT, 'reference', 'bankBranches.txt')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--input', default=DEFAULT_IN)
    ap.add_argument('--output', default=DEFAULT_OUT)
    ap.add_argument('--sheet', default='清洗结果')
    args = ap.parse_args()

    wb = openpyxl.load_workbook(args.input, read_only=True)
    if args.sheet not in wb.sheetnames:
        print('找不到 sheet：%s（现有：%s）' % (args.sheet, wb.sheetnames))
        return 2
    ws = wb[args.sheet]

    rows, bad = [], 0
    for i, r in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
        if not r or len(r) < 2:
            continue
        name = str(r[0]).strip() if r[0] is not None else ''
        code = str(r[1]).strip() if r[1] is not None else ''
        if not name or len(code) != 12 or not code.isdigit() or '-' in name:
            bad += 1
            continue
        rows.append(name + '-' + code)

    wb.close()

    with open(args.output, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(rows) + '\n')

    size = os.path.getsize(args.output)
    print('导出 %d 条 -> %s（%.1f MB），跳过异常 %d 条' % (len(rows), args.output, size / 1048576.0, bad))
    return 0


if __name__ == '__main__':
    sys.exit(main())