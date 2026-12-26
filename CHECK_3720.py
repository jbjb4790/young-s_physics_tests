#!/usr/bin/env python3
"""Check a Young's Physics source ZIP or folder without modifying it."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
import zipfile

CATALOG = 'site/assets/data/catalog.json'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def inventory(path, wanted):
    if path.is_dir():
        roots = [p for p in [path, *path.iterdir()] if p.is_dir() and (p / CATALOG).is_file() and (p / 'package.json').is_file()]
        if len(roots) != 1:
            raise ValueError('현재 프로젝트의 루트 폴더 한 개를 지정해 주세요.')
        root = roots[0]
        return {name: digest((root / name).read_bytes()) for name in wanted if (root / name).is_file()}
    with zipfile.ZipFile(path) as z:
        names = [i.filename for i in z.infolist() if not i.is_dir() and not i.filename.startswith('__MACOSX/')]
        roots = [p[:-len(CATALOG)] for p in names if p.endswith(CATALOG) and p[:-len(CATALOG)] + 'package.json' in names]
        if len(roots) != 1 or len(set(names)) != len(names):
            raise ValueError('유효한 전체 프로젝트 ZIP인지 확인해 주세요.')
        prefix = roots[0]
        return {name: digest(z.read(prefix + name)) for name in wanted if prefix + name in names}

def main():
    if len(sys.argv) != 2:
        print('python CHECK_3720.py "현재 전체 소스 ZIP 또는 폴더"')
        return 2
    manifest = json.loads(Path(__file__).with_name('PATCH_MANIFEST_3720.json').read_bytes())
    target = manifest['targetChecks']
    for rel in target:
        path = PurePosixPath(rel)
        if path.is_absolute() or '..' in path.parts or '\\' in rel or ':' in rel:
            raise ValueError('비정상적인 상대 경로입니다.')
    current = inventory(Path(sys.argv[1]), target)
    if current == target:
        print('ALREADY_COMPLETE  v3.7.20')
        return 0
    results = []
    for label, entry in manifest['baseVariants'].items():
        expected = target.copy()
        expected.update(entry['changed'])
        for name in entry['newPaths']:
            del expected[name]
        different = [name for name in target if expected.get(name) != current.get(name)]
        if not different:
            print('PASS_BASE ', label, ' → ', entry['patchName'])
            return 0
        results.append((len(different), label, different))
    count, label, different = min(results)
    print('STOP  가장 가까운 기준', label, '과 다른 경로', count, '개')
    for rel in different[:12]:
        print(' ', rel)
    print('수정된 경로를 비교해 주세요. 이 검사는 소스를 변경하지 않습니다.')
    return 1

if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, KeyError, ValueError, zipfile.BadZipFile) as exc:
        print('STOP', exc)
        sys.exit(2)
