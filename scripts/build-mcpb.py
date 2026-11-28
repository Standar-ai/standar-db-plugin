# Empaqueta release/standar-db-staging.mcpb y SHA256SUMS a partir de dist/bridge.js y packaging/manifest.json.
import hashlib, json, os, zipfile
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rel = os.path.join(root, 'release'); os.makedirs(rel, exist_ok=True)
json.load(open(os.path.join(root, 'packaging', 'manifest.json')))  # validate JSON
out = os.path.join(rel, 'standar-db-staging.mcpb')
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    z.write(os.path.join(root, 'packaging', 'manifest.json'), 'manifest.json')
    z.write(os.path.join(root, 'dist', 'bridge.js'), 'server/bridge.js')
def sha(p): return hashlib.sha256(open(p, 'rb').read()).hexdigest()
with open(os.path.join(rel, 'SHA256SUMS'), 'w') as f:
    for name in ['bridge.js', 'standar-db-staging.mcpb']:
        f.write(f"{sha(os.path.join(rel, name))}  {name}\n")
print(open(os.path.join(rel, 'SHA256SUMS')).read())
