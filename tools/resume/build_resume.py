"""Build resume HTML (for headless-Edge PDF) and DOCX from a simple Markdown file.
Usage: python build_resume.py <in.md> <out.html> <out.docx>
Supports: '# ' name, '## ' section, '- ' bullets, plain lines, **bold** inline.
Stdlib only.
"""
import html, re, sys, zipfile

src, out_html, out_docx = sys.argv[1:4]
lines = open(src, encoding="utf-8").read().splitlines()

blocks = []  # (kind, text)
for ln in lines:
    s = ln.rstrip()
    if not s:
        continue
    if s.startswith("# "):
        blocks.append(("name", s[2:]))
    elif s.startswith("## "):
        blocks.append(("h2", s[3:]))
    elif s.startswith("- "):
        blocks.append(("li", s[2:]))
    else:
        blocks.append(("p", s))

BOLD = re.compile(r"\*\*(.+?)\*\*")

# ---------- HTML ----------
def inline_html(t):
    out, pos = [], 0
    for m in BOLD.finditer(t):
        out.append(html.escape(t[pos:m.start()]))
        out.append("<b>" + html.escape(m.group(1)) + "</b>")
        pos = m.end()
    out.append(html.escape(t[pos:]))
    return "".join(out)

css = """
@page { size: Letter; margin: 0.5in 0.6in; }
body { font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; line-height: 1.25; color: #000; margin: 0; }
h1 { font-size: 18pt; margin: 0 0 2pt 0; text-align: center; }
p.contact { text-align: center; margin: 0 0 1pt 0; }
h2 { font-size: 11.5pt; text-transform: uppercase; border-bottom: 1px solid #000; margin: 8pt 0 3pt 0; padding-bottom: 1pt; }
p { margin: 0 0 1.5pt 0; }
p.li { padding-left: 14pt; text-indent: -8pt; margin: 0 0 1.5pt 0; }
"""
body, in_list, first_p = [], False, True
for kind, t in blocks:
    if kind != "li" and in_list:
        body.append("</ul>"); in_list = False
    if kind == "name":
        body.append(f"<h1>{inline_html(t)}</h1>")
    elif kind == "h2":
        body.append(f"<h2>{inline_html(t)}</h2>"); first_p = False
    elif kind == "li":
        body.append(f'<p class="li">• {inline_html(t)}</p>')
    else:
        cls = ' class="contact"' if first_p else ""
        body.append(f"<p{cls}>{inline_html(t)}</p>")
if in_list:
    body.append("</ul>")
name = blocks[0][1]
open(out_html, "w", encoding="utf-8").write(
    f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(name)} Resume</title>'
    f"<style>{css}</style></head><body>\n" + "\n".join(body) + "\n</body></html>\n")

# ---------- DOCX ----------
def runs_xml(t, size=None, bold_all=False):
    parts, pos = [], 0
    for m in BOLD.finditer(t):
        parts.append((t[pos:m.start()], False)); parts.append((m.group(1), True)); pos = m.end()
    parts.append((t[pos:], False))
    out = []
    for txt, b in parts:
        if not txt:
            continue
        rpr = ""
        if b or bold_all: rpr += "<w:b/>"
        if size: rpr += f'<w:sz w:val="{size}"/>'
        out.append(f'<w:r><w:rPr>{rpr}</w:rPr><w:t xml:space="preserve">{html.escape(txt, quote=False)}</w:t></w:r>')
    return "".join(out)

paras, first_p = [], True
for kind, t in blocks:
    if kind == "name":
        paras.append(f'<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>{runs_xml(t)}</w:p>')
    elif kind == "h2":
        paras.append(f'<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>{runs_xml(t.upper())}</w:p>'); first_p = False
    elif kind == "li":
        paras.append('<w:p><w:pPr><w:pStyle w:val="ListParagraph"/></w:pPr>'
                     f"{runs_xml(chr(0x2022) + " " + t)}</w:p>")
    else:
        jc = '<w:jc w:val="center"/>' if first_p else ""
        paras.append(f"<w:p><w:pPr>{jc}</w:pPr>{runs_xml(t)}</w:p>")

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
document = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {W}><w:body>' + "".join(paras) +
            '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="864" w:bottom="720" w:left="864" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>'
            "</w:body></w:document>")
styles = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles {W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="21"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="30" w:line="252" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="40"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="000000"/></w:pBdr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="360"/></w:tabs><w:ind w:left="360" w:hanging="200"/></w:pPr></w:style>
</w:styles>'''
numbering = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering {W}>
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="240"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'''
ctypes = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>'''
rels = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>'''
docrels = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>'''
core = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>{html.escape(name)} Resume</dc:title><dc:creator>{html.escape(name)}</dc:creator></cp:coreProperties>'''
with zipfile.ZipFile(out_docx, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", ctypes)
    z.writestr("_rels/.rels", rels)
    z.writestr("word/document.xml", document)
    z.writestr("word/_rels/document.xml.rels", docrels)
    z.writestr("word/styles.xml", styles)
    z.writestr("word/numbering.xml", numbering)
    z.writestr("docProps/core.xml", core)
    z.writestr("docProps/app.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>build_resume.py</Application></Properties>')
print("ok", len(blocks), "blocks")
