import json, os, sys, urllib.request
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
D=sys.argv[1]; KEY=os.environ["GKEY"]
res=json.load(open(f"{D}/result.json"))
nums={r.get("printed_page_number") for r in res}
for r in res:
    if r.get("printed_page_number") is None: r["printed_page_number"]=min(set(range(1,len(res)+1))-nums)
res.sort(key=lambda r:r["printed_page_number"])
items=sum(1 for r in res for b in r["blocks"] if b["type"]=="item")
# --- summary for a foreigner
english="\n".join(f'[p{r["printed_page_number"]}] '+("## " if b["type"]=="heading" else "")+b["english"] for r in res for b in r["blocks"])
ask=f"""Below is the English translation of a 16-page Myanmar government document. Write a short plain-English briefing for a foreign business person, as JSON:
{{"title":"<what this document is, one line>","from":"<issuer>","what_it_is":"<2-3 sentences>",
 "main_groups":["<group headings, max 14, short>"],"what_it_means":"<2-3 sentences: why it matters to a foreigner/importer>",
 "actions_deadlines":"<any actions, dates, fees or deadlines stated in the text; if none, say 'None stated in the document.'>",
 "check_with_official":"<1 sentence on terms to confirm with the issuing office, e.g. abbreviations>"}}
Only use facts in the text. Text:\n{english}"""
body={"contents":[{"parts":[{"text":ask}]}],"generationConfig":{"responseMimeType":"application/json","temperature":0.1}}
url=f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent?key={KEY}"
S=json.loads(json.loads(urllib.request.urlopen(urllib.request.Request(url,json.dumps(body).encode(),{"Content-Type":"application/json"}),timeout=300).read())["candidates"][0]["content"]["parts"][0]["text"])
json.dump(S,open(f"{D}/summary.json","w"),indent=1,ensure_ascii=False)
# --- document
doc=Document()
st=doc.styles["Normal"]; st.font.name="Calibri"; st.font.size=Pt(10.5)
st.element.rPr.rFonts.set(qn("w:cs"),"Noto Sans Myanmar")
for s in doc.sections: s.left_margin=s.right_margin=Cm(2); s.top_margin=s.bottom_margin=Cm(1.8)
NAVY=RGBColor(0x1e,0x3a,0x8a)
def h(text,size=16,color=NAVY):
    p=doc.add_paragraph(); r=p.add_run(text); r.bold=True; r.font.size=Pt(size); r.font.color.rgb=color; return p
def para(label,text):
    p=doc.add_paragraph(); r=p.add_run(label+"  "); r.bold=True; p.add_run(text)
def my(run): run.font.name="Noto Sans Myanmar"; run._element.rPr.rFonts.set(qn("w:cs"),"Noto Sans Myanmar"); run._element.rPr.rFonts.set(qn("w:eastAsia"),"Noto Sans Myanmar")
h("English translation — "+S["title"],17)
p=doc.add_paragraph(); r=p.add_run("⚠ AI translation (Vetro Junction Interpreter) — for understanding only, NOT a certified translation. "
  "Confirm important details with the issuing office before acting."); r.italic=True; r.font.size=Pt(9); r.font.color.rgb=RGBColor(0xb4,0x53,0x09)
h("Summary for you",13)
para("What it is:",S["what_it_is"]); para("Issued by:",S["from"]); para("What it means:",S["what_it_means"])
para("Actions / deadlines:",S["actions_deadlines"]); para("Check with the office:",S["check_with_official"])
para("Size:",f"{len(res)} pages, {items} listed items. Pages were scanned out of order — this translation follows the printed page numbers 1–{len(res)}.")
h("Main groups in the list",12)
for g in S["main_groups"]: doc.add_paragraph(g,style="List Bullet")
doc.add_page_break()
h("Full translation (Burmese | English)",13)
for r in res:
    h(f"Page {r['printed_page_number']}",11,RGBColor(0x47,0x55,0x69))
    t=doc.add_table(rows=0,cols=3); t.style="Table Grid"
    for b in r["blocks"]:
        c=t.add_row().cells
        c[0].text=b["number"]; rr=c[1].paragraphs[0].add_run(b["burmese"]); my(rr); c[2].text=b["english"]
        if b["type"]!="item":
            for cell in c[1:]:
                for run in cell.paragraphs[0].runs: run.bold=True
    for row in t.rows:
        row.cells[0].width=Cm(1); row.cells[1].width=Cm(8); row.cells[2].width=Cm(8)
out=f"{D}/Department of Trade - Trade Fair goods list - ENGLISH.docx"; doc.save(out); print(out, items, "items"); print(json.dumps(S,indent=1,ensure_ascii=False))
