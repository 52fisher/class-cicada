# -*- coding: utf-8 -*-
"""生成 favicon.ico（多尺寸）与 favicon.png（256px 备用）"""
from PIL import Image

src = Image.open('app-icon-source.png').convert('RGBA')

# 多尺寸 ICO（Windows：16=标签页/标题栏，32/48=任务栏与快捷方式，256=大图标）
sizes = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
src.save('public/favicon.ico', format='ICO', sizes=sizes)

# 现代浏览器备用 PNG（256px）
png = src.resize((256, 256), Image.LANCZOS)
png.save('public/favicon.png', format='PNG')

print('OK: public/favicon.ico + public/favicon.png generated')
