import json, yaml, sys

ws = r'C:\Users\21402\AppData\Local\hermes\kanban\workspaces\t_a649ffc6'

# Load both seed files
with open(ws + r'\seeds\regions.seed.json', encoding='utf-8') as f:
    regions = json.load(f)
with open(ws + r'\seeds\lottery_rules.seed.json', encoding='utf-8') as f:
    rules = json.load(f)
with open(ws + r'\config\sources.yaml', encoding='utf-8') as f:
    sources = yaml.safe_load(f)

# Validation
issues = []
if len(regions) != 36:
    issues.append(f'regions count {len(regions)} != 36')
province_codes = {r['region_code'] for r in regions if r['level'] == 'province'}
city_codes = {r['region_code'] for r in regions if r['level'] == 'planned_city'}
if len(province_codes) != 31:
    issues.append(f'provinces {len(province_codes)} != 31')
if len(city_codes) != 5:
    issues.append(f'cities {len(city_codes)} != 5')

if len(rules) != 36:
    issues.append(f'rules count {len(rules)} != 36')
for r in rules:
    if r.get('program_status') != 'monitoring':
        issues.append(f'rule {r["_id"]} program_status != monitoring')

# Cross-check rules.region_code in regions.region_code
region_codes = {r['region_code'] for r in regions}
rule_codes = {r['region_code'] for r in rules}
if region_codes != rule_codes:
    issues.append(f'region/rules mismatch: missing in rules={region_codes - rule_codes}, missing in regions={rule_codes - region_codes}')

# Check sources.yaml
if 'sources' not in sources:
    issues.append('sources.yaml missing sources')
else:
    if len(sources['sources']) != 10:
        issues.append(f'sources count {len(sources["sources"])} != 10')
    for s in sources['sources']:
        if s['region_code'] not in region_codes:
            issues.append(f'source {s["region_code"]} not in regions')
        if s.get('enabled') is not False:
            issues.append(f'source {s["region_code"]} enabled != false')

# Check template files exist
import os
for path in [
    r'\templates\lottery_results.template.csv',
    r'\templates\lottery_results.template.json',
    r'\templates\lottery_results.batch.template.json',
    r'\templates\lottery_periods.template.csv',
    r'\templates\lottery_periods.template.json',
    r'\templates\lottery_rule_update.template.json',
    r'\templates\import_guide.md',
    r'\docs\collections.md',
    r'\docs\indexes.md',
    r'\docs\enums.md',
    r'\docs\maintenance.md',
    r'\config\sources_guide.md',
    r'\config\sources.yaml',
]:
    full = ws + path
    if not os.path.isfile(full):
        issues.append(f'missing file: {path}')
    else:
        size = os.path.getsize(full)
        if size < 100:
            issues.append(f'file too small ({size} bytes): {path}')

print('=== VALIDATION REPORT ===')
print(f'regions: {len(regions)} (provinces={len(province_codes)}, cities={len(city_codes)})')
print(f'rules: {len(rules)}')
print(f'sources: {len(sources.get("sources", []))}')
print(f'issues: {len(issues)}')
for issue in issues:
    print('  -', issue)
print('=== END ===')
sys.exit(0 if not issues else 1)