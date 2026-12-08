import sys
sys.path.insert(0, __file__.rsplit("/", 1)[0] + "/data")
from airports import rows, EU_CODES
def q(v): return "'" + str(v).replace("'", "''") + "'"
r = rows()
codes = [x[0] for x in r]
assert len(codes) == len(set(codes)), [c for c in codes if codes.count(c) > 1]
vals = ",\n".join(f"  ({q(a)}, {q(b)}, {q(c)}, {q(d)}, {q(e)}, {q(f)}, {g}, {h}, {1 if e in EU_CODES else 0}, {i * 10})" for i, (a, b, c, d, e, f, g, h) in enumerate(r))
print(f"-- {len(r)} sân bay ({sum(1 for x in r if x[6])} của Việt Nam)")
print("INSERT OR IGNORE INTO airports (iata, name, city, country, country_code, region, is_vn, is_international, is_eu, sort_order, is_active, created_at, updated_at)\nSELECT column1, column2, column3, column4, column5, column6, column7, column8, column9, column10, 1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now') FROM (VALUES\n" + vals + "\n);")
