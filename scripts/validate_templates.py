import json, os, sys

ws = r'C:\Users\21402\AppData\Local\hermes\kanban\workspaces\t_a649ffc6\templates'
files = [
    'lottery_results.template.json',
    'lottery_results.batch.template.json',
    'lottery_periods.template.json',
    'lottery_rule_update.template.json',
]
issues = []
for f in files:
    p = os.path.join(ws, f)
    try:
        with open(p, encoding='utf-8') as fp:
            data = json.load(fp)
        # basic shape checks
        if 'period' in f or 'rule_update' in f:
            assert isinstance(data, dict), f'{f} root not object'
        print(f'{f}: ok ({len(open(p, encoding="utf-8").read())} bytes)')
    except Exception as e:
        issues.append(f'{f}: {e}')

# CSV sanity check (look for header)
import csv
for f in ['lottery_results.template.csv', 'lottery_periods.template.csv']:
    p = os.path.join(ws, f)
    with open(p, encoding='utf-8-sig') as fp:
        r = csv.DictReader(fp)
        rows = list(r)
        print(f'{f}: {len(rows)} rows, cols={r.fieldnames}')
        if len(rows) == 0:
            issues.append(f'{f}: no sample row')

print(f'issues: {len(issues)}')
for x in issues:
    print(' -', x)
sys.exit(0 if not issues else 1)