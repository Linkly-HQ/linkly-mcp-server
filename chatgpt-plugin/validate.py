#!/usr/bin/env python3
# Validates this package against the limits in OpenAI's plugin submission docs. Run: python3 validate.py .
import json,re,sys,os,struct
root=sys.argv[1]; errs=[]; warn=[]
def e(m): errs.append(m)
P=json.load(open(f'{root}/plugin.json',encoding='utf-8')); M=json.load(open(f'{root}/mcp.json',encoding='utf-8'))
if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]{0,63}',P['name']): e('name format')
if not re.fullmatch(r'\d+\.\d+\.\d+',P['version']): e('version semver')
if len(P['description'])>1024: e('description >1024 (%d)'%len(P['description']))
a=P['author']; 
if not a.get('name') or len(a['name'])>120: e('author.name')
for k in ('homepage','repository'):
    if not P[k].startswith('https://') or len(P[k])>2048: e(k)
if len(P['keywords'])>25: e('keywords')
x=P['extensions']['com.openai']
for bad in ('apps','hooks'):
    if bad in x or bad in P: e('forbidden '+bad)
i=x['interface']
lim={'displayName':30,'shortDescription':30,'longDescription':4000,'developerName':80}
for k,v in lim.items():
    if len(i[k])>v: e(f'{k} {len(i[k])}>{v}')
if '\n' in i['shortDescription']: e('shortDescription multiline')
cats='Productivity|Creativity|Developer Tools|Business & Operations|Data & Analytics|Communication|Education & Research|Security|Finance|Healthcare|Travel|Entertainment|Other'.split('|')
if i['category'] not in cats: e('category')
if len(i.get('capabilities',[]))>20 or any(len(c)>120 for c in i.get('capabilities',[])): e('capabilities')
for k in ('websiteURL','supportURL','privacyPolicyURL','termsOfServiceURL'):
    if not i[k].startswith('https://') or len(i[k])>1024: e(k)
dp=i['defaultPrompt']
if len(dp)>3 or len(set(dp))!=len(dp) or any(len(p)>128 or '@' in p for p in dp): e('defaultPrompt')
def lum(h):
    c=[int(h[j:j+2],16)/255 for j in (1,3,5)]
    c=[v/12.92 if v<=0.03928 else ((v+0.055)/1.055)**2.4 for v in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
bc=i['brandColor']
if not re.fullmatch(r'#[0-9A-Fa-f]{6}',bc): e('brandColor')
else:
    L=lum(bc)
    for name,o in (('white','#FFFFFF'),('#212121','#212121')):
        r=(max(L,lum(o))+0.05)/(min(L,lum(o))+0.05)
        print(f'contrast vs {name}: {r:.2f}')
        if r<2: e('brand contrast vs '+name)
for k in ('composerIcon','logo'):
    p=os.path.join(root,i[k]); 
    if not os.path.isfile(p): e('missing '+p); continue
    b=open(p,'rb').read()
    if b[:8]!=b'\x89PNG\r\n\x1a\n': e(k+' not png'); continue
    w,h=struct.unpack('>II',b[16:24]); print(k,w,'x',h,len(b),'bytes')
    if w!=h or w<48 or w>4096 or len(b)>5*1024*1024: e(k+' size')
sk=os.path.join(root,x['onboardingSkill'])
t=open(sk,encoding='utf-8').read(); m=re.match(r'---\n(.*?)\n---\n(.+)',t,re.S)
if not m: e('skill frontmatter')
else:
    fm=dict(l.split(': ',1) for l in m.group(1).split('\n')); 
    if set(fm)!={'name','description'}: warn.append('skill frontmatter keys: '+','.join(fm))
    if len(fm['description'])>1024: e('skill description >1024 (%d)'%len(fm['description']))
    if not m.group(2).strip(): e('skill body empty')
    print('skill:',fm['name'],len(fm['description']),'chars desc')
r=x['review']; tc=r['test_cases']
if len(tc['positive'])!=5 or len(tc['negative'])!=3: e('test case counts')
for c in tc['positive']:
    for k in ('description','prompt','tools_triggered','expected_behavior'):
        if not c.get(k): e('positive missing '+k)
for c in tc['negative']:
    for k in ('description','prompt'):
        if not c.get(k): e('negative missing '+k)
for k in ('test_credentials','reviewer_instructions'):
    if k in json.dumps(P): e('forbidden '+k)
s=M['mcpServers']; 
if len(s)!=1: e('one MCP server only')
for n,v in s.items():
    au=v.get('extensions',{}).get('com.openai',{}).get('auth')
    if au is None:
        print('mcp server',n,v['url'],'(no auth block: reuses the existing app connection)'); continue
    cl=au.get('client',{}); mode=cl.get('mode')
    ok=au.get('type') in ('oauth','mixed') and all(au.get(k,'').startswith('https://') for k in ('authorizationUrl','tokenUrl')) and mode in ('provided','dcr','cimd')
    if mode=='provided' and not cl.get('clientId'): ok=False
    if mode=='dcr' and not au.get('registrationUrl','').startswith('https://'): ok=False
    if not ok: e('oauth block (docs: type, authorizationUrl, tokenUrl, client.mode; provided needs clientId, dcr needs registrationUrl)')
    if v.get('headers'): e('headers not allowed')
    print('mcp server',n,v['url'],au['type'],au['client'])
print('ERRORS:',errs or 'none'); print('WARN:',warn or 'none'); sys.exit(1 if errs else 0)
