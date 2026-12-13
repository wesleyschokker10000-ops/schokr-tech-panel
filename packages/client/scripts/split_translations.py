"""Split the generated translations.ts dictionary into per-language JSON chunks.

Run after updating src/translations.ts. That file remains the canonical source.
"""
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = (root / 'src' / 'translations.ts').read_text()
output = root / 'src' / 'translations'
output.mkdir(exist_ok=True)

blocks = re.findall(r'^  ([a-z]{2}): \{\n(.*?)^  \},?$', source, re.MULTILINE | re.DOTALL)
if len(blocks) != 8:
    raise SystemExit(f'Expected 8 language dictionaries, found {len(blocks)}')

for language, body in blocks:
    dictionary = json.loads('{' + re.sub(r',\s*$', '', body.rstrip()) + '}')
    (output / f'{language}.json').write_text(
        json.dumps(dictionary, ensure_ascii=False, separators=(',', ':')) + '\n'
    )
    print(language, len(dictionary))
