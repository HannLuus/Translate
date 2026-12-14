import base64, json, os, sys, glob, urllib.request, concurrent.futures as cf, time
KEY = os.environ["GKEY"]  # never hard-code keys; D = sys.argv[1]
URL = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent?key={KEY}"
PROMPT = """You are a professional Burmese→English translator. This image is ONE page of a scanned Myanmar document.
Return JSON only:
{"printed_page_number": <integer from the Burmese numeral printed at the top, or null>,
 "blocks": [ {"type":"heading"|"item"|"text", "number": "<item number in Western digits, or empty>",
             "burmese": "<exact Burmese text as written, Unicode>", "english": "<accurate English>"} ]}
Rules: keep every line, in reading order; keep sub-items (e.g. '- BYD SEALION 5 (SUV)') as items with empty number;
text already in English/Latin: copy as is; use standard trade/technical English terms; never invent content; if a word is unreadable write [unclear]."""
def page(f):
    body = {"contents":[{"parts":[{"text":PROMPT},{"inline_data":{"mime_type":"image/jpeg","data":base64.b64encode(open(f,"rb").read()).decode()}}]}],
            "generationConfig":{"responseMimeType":"application/json","temperature":0.1}}
    for a in range(3):
        try:
            r = json.loads(urllib.request.urlopen(urllib.request.Request(URL, json.dumps(body).encode(), {"Content-Type":"application/json"}), timeout=300).read())
            d = json.loads(r["candidates"][0]["content"]["parts"][0]["text"]); d["file"]=os.path.basename(f)
            d["tokens"]=r.get("usageMetadata",{}); return d
        except Exception as e:
            err=e; time.sleep(5)
    return {"file":os.path.basename(f),"error":str(err)}
t=time.time()
with cf.ThreadPoolExecutor(6) as ex: res=list(ex.map(page, sorted(glob.glob(f"{D}/hi-*.jpg"))))
json.dump(res, open(f"{D}/result.json","w"), ensure_ascii=False, indent=1)
print("secs", int(time.time()-t))
for r in res: print(r["file"], "page", r.get("printed_page_number"), "blocks", len(r.get("blocks",[])), r.get("error",""), r.get("tokens",{}).get("totalTokenCount"))
