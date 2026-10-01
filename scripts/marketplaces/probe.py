# HTTP-доступность: только фиксированные публичные примеры, без cookies/секретов.
import concurrent.futures, html, json, pathlib, re, subprocess, sys
samples = json.loads(pathlib.Path(sys.argv[1]).read_text())
out = pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
def probe(pair):
    i, sample = pair
    body = out / ('body-%02d.html' % i)
    p = subprocess.run(['curl','--silent','--show-error','--proto','=https','--proto-redir','=https','--max-time','8','--max-redirs','3','--max-filesize','4194304','-L','-o',str(body),'-w','%{http_code} %{size_download} %{time_total}',sample['url']],capture_output=True,text=True)
    text = body.read_text(errors='replace') if body.exists() else ''
    title = re.search(r'<title[^>]*>(.*?)</title>',text,re.I|re.S)
    return {**sample,'http':p.stdout,'curl_exit':p.returncode,'title':html.unescape(title.group(1))[:300] if title else None,'json_ld':len(re.findall(r'application/ld\+json',text)), 'products': [dict((k,v) for k,v in json.loads(x).items() if k in ['@type','name','sku','url','brand','category','additionalProperty']) for x in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>',text,re.S) if json.loads(x).get('@type')=='Product'], 'blocked':bool(re.search(r'__wbaas|captcha|доступ ограничен|подтвердите, что|робот',text,re.I))}
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
    results=list(executor.map(probe,enumerate(samples)))
(out/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
for r in results: print(r['source'],r['http'],r['curl_exit'],r['title'])
