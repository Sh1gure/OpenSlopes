"""Make self-contained OpenSlopes archives from a completed build.

Uses only the Python standard library. Run npm run build first.
"""
import argparse
import hashlib
from pathlib import Path
import plistlib
import shutil
import stat
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
SHARED = {'public-patterns.txt': DIST / 'phone/public-patterns.txt',
          'OpenSlopes.html': DIST / 'phone/OpenSlopes.html',
          'recording-mesh.js': DIST / 'recording-mesh.js'}
MAPS = sorted((ROOT / 'web/maps').glob('*.gz'))
RELAY = ['relay/server.mjs', 'relay/public.mjs', 'relay/setup.mjs', 'relay/mail.mjs', 'relay/vault.mjs',
         'relay/sources.mjs', 'relay/mountain.mjs', 'relay/README.md', 'relay/Caddyfile', 'relay/compose.yaml']
PROJECT_FILES = [
    *RELAY,
    '.gitignore', 'LICENSE', 'README.md', 'package.json', 'package-lock.json',
    'deploy/Caddyfile', 'deploy/operators.caddy', 'deploy/check.mjs', 'deploy/verify-website.mjs',
    'web/index.html', 'web/privacy.html', 'web/tracker.html', 'web/mountain.css', 'web/manifest.webmanifest', 'web/style.css', 'web/sw.js',
    'web/app/*.js', 'web/app/*.json', 'web/assets/*.png', 'web/assets/*.svg', 'web/assets/*.ttf',
    'web/assets/*.txt', 'web/maps/terrain.json', 'web/maps/*.gz',
    'docs/*.md', 'docs/*.txt', 'docs/licenses/*.txt', 'docs/screens/*.png',
    'docs/screens/klinovec/*.png',
    'tests/*.mjs', 'tests/*.java', 'tests/watch/*.swift', 'tests/*.test.js', 'tests/protocol/*.java', 'tests/protocol/*.swift',
    'tools/*.mjs', 'tools/review.html', 'tools/*.py',
    'ios/*.swift', 'ios/*Info.plist', 'ios/*.entitlements', 'ios/*.xcstrings',
    'ios/Phone/InfoPlist.xcstrings', 'ios/Watch/InfoPlist.xcstrings',
    'ios/Phone/PrivacyInfo.xcprivacy', 'ios/Watch/PrivacyInfo.xcprivacy',
    'ios/WatchWidgets/PrivacyInfo.xcprivacy', 'ios/Assets.xcassets/**/*.png',
    'ios/Assets.xcassets/**/Contents.json', 'ios/OpenSlopes.xcodeproj/project.pbxproj',
    'ios/OpenSlopes.xcodeproj/xcshareddata/xcschemes/*.xcscheme',
    'android/build.gradle', 'android/settings.gradle', 'android/gradle.properties',
    'android/gradlew', 'android/gradlew.bat', 'android/gradle/wrapper/gradle-wrapper.jar',
    'android/gradle/wrapper/gradle-wrapper.properties',
    'android/app/build.gradle', 'android/app/src/main/AndroidManifest.xml',
    'android/app/src/debug/AndroidManifest.xml', 'android/app/src/debug/res/xml/relay_test.xml',
    'android/app/src/main/java/**/*.java', 'android/app/src/main/res/**/*.xml',
    'dist/phone/OpenSlopes.html', 'dist/phone/resorts.json', 'dist/phone/public-patterns.txt',
    'dist/recording-mesh.js',
]


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def verify_zip(path):
    with ZipFile(path) as archive:
        bad = archive.testzip()
        check(not bad, 'Corrupt file in archive ' + str(bad))
        check(len(archive.namelist()) == len(set(archive.namelist())), 'Duplicate file')
        for name in archive.namelist():
            check('..' not in Path(name).parts and not name.startswith('/'), 'Invalid archive path')
            check(not name.endswith(('.DS_Store', '.keystore', '.jks', 'local.properties')),
                  'Unexpected private file in package')
            check(Path(name).name not in {'.env', 'token', 'latest.json', 'latest.json.next'},
                  'Found private relay data in package')
            check(not any(p in {'data', 'backups', 'sessions'} for p in Path(name).parts)
                  or '/relay/' not in name, 'Private directory in relay')
            check(not name.endswith(('.p12', '.p8', '.pem', '.key', '.mobileprovision',
                                     '.mail', '.db', '.sqlite', '.env')), 'Unexpected key or state file')


def make_zip(output, base, files, prefix='', extra=()):
    entries = [(p, base) for p in sorted(set(files))] + [(p, ROOT) for p in extra]
    temp = output.with_suffix('.partial')
    with ZipFile(temp, 'w', compression=ZIP_DEFLATED, compresslevel=8) as archive:
        for path, directory in entries:
            check(path.is_file() and not path.is_symlink() and directory in path.resolve().parents,
                  'Unexpected path ' + str(path))
            target = prefix + path.relative_to(directory).as_posix()
            kind = ZIP_STORED if path.suffix in ['.png', '.gz', '.jar'] else ZIP_DEFLATED
            archive.write(path, target, compress_type=kind)
    verify_zip(temp)
    temp.replace(output)
    print(output.name, len(entries), 'files')
    return output


def source():
    inputs = []
    for pattern in PROJECT_FILES:
        matches = list(ROOT.glob(pattern))
        if not pattern.startswith('docs/screens/'):
            check(matches, 'Missing source ' + pattern)
        inputs.extend(matches)
    return make_zip(DIST / 'OpenSlopes-source.zip', ROOT, inputs, 'OpenSlopes/')


def relay():
    return make_zip(DIST / 'OpenSlopes-relay.zip', ROOT, [ROOT / f for f in [*RELAY, 'LICENSE']], 'OpenSlopes/')


def site():
    base = DIST / 'site'
    files = [base / x for x in ('index.html', 'privacy.html', 'tracker.html', 'mountain.css', 'app/resort.js',
                                      'manifest.webmanifest', 'app/main.js', 'sw.js', 'style.css')]
    for folder in ('maps', 'assets'):
        for original in (ROOT / 'web' / folder).iterdir():
            if original.name.startswith('.'):
                continue
            path = base / folder / original.name
            check(original.read_bytes() == path.read_bytes(), 'Stale web asset ' + path.name)
            files.append(path)
    # Explicit public deployment files only. No private relay service, keys or state.
    guides = ['deploy/Caddyfile', 'deploy/operators.caddy', 'docs/static-site.md',
              'docs/public-feeds.md', 'docs/website.md', 'LICENSE']
    extras = ['relay/public.mjs', 'relay/mountain.mjs', 'relay/sources.mjs']
    return make_zip(DIST / 'OpenSlopes-web.zip', base, files,
                    extra=[ROOT / name for name in guides + extras])


def website_update():
    # 0.3.0 already ships the same maps, art and fonts. Keep static updates
    # beside Caddy config so the operator can publish only site/ at the root.
    files = [DIST / 'site' / path for path in
             ['index.html', 'privacy.html', 'tracker.html', 'style.css', 'mountain.css', 'sw.js',
              'manifest.webmanifest', 'app/main.js', 'app/resort.js']]
    extra = [ROOT / path for path in ['deploy/Caddyfile', 'deploy/operators.caddy',
             'docs/static-site.md', 'docs/website.md', 'docs/public-feeds.md', 'LICENSE']]
    return make_zip(DIST / 'OpenSlopes-web-update.zip', DIST, files, extra=extra)


def android(apk):
    verify_zip(apk)
    with ZipFile(apk) as archive:
        for name, file in SHARED.items():
            check(archive.read('assets/' + name) == file.read_bytes(), 'Rebuild Android ' + name)
        for file in MAPS:
            check(archive.read('assets/maps/' + file.stem + '.bin') == file.read_bytes(),
                  'Rebuild Android maps ' + file.name)
    output = DIST / 'OpenSlopes-android.apk'
    if apk.resolve() != output:
        shutil.copyfile(apk, output)
    return output


def simulator(bundle):
    info = plistlib.loads((bundle / 'Info.plist').read_bytes())
    check(info.get('DTPlatformName') == 'iphonesimulator' and bundle.name == 'OpenSlopes.app',
          'Choose the built iOS simulator app')
    check((bundle / 'OpenSlopes').stat().st_mode & stat.S_IXUSR, 'Missing executable')
    for name, file in SHARED.items():
        check((bundle / name).read_bytes() == file.read_bytes(), 'Rebuild iOS ' + name)
    check((bundle / 'resorts.json').read_bytes() == (DIST / 'phone/resorts.json').read_bytes(),
          'Rebuild iOS resort index')
    watch = bundle / 'Watch/WatchSlopes.app'
    controls = bundle / 'PlugIns/Controls.appex'
    displays = watch / 'PlugIns/WatchDisplays.appex'
    for target, platform in [(controls, 'iphonesimulator'), (watch, 'watchsimulator'),
                             (displays, 'watchsimulator')]:
        meta = plistlib.loads((target / 'Info.plist').read_bytes())
        check(meta.get('DTPlatformName') == platform, 'Incompatible simulator target ' + target.name)
        check(meta.get('CFBundleShortVersionString') == info.get('CFBundleShortVersionString'),
              'Out-of-date target ' + target.name)
        check((target / meta['CFBundleExecutable']).stat().st_mode & stat.S_IXUSR,
              'Missing executable in ' + target.name)
    for target in [bundle, watch, displays]:
        check((target / 'PrivacyInfo.xcprivacy').is_file(), 'Missing privacy manifest ' + target.name)
    for file in MAPS:
        check((bundle / 'maps' / file.name).read_bytes() == file.read_bytes(),
              'Rebuild iOS maps ' + file.name)
    files = [p for p in bundle.rglob('*') if p.is_file() and not p.name.startswith('.')]
    return make_zip(DIST / 'OpenSlopes-iOS-Simulator.zip', bundle.parent, files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apk', type=Path)
    parser.add_argument('--simulator', type=Path)
    parser.add_argument('--website', action='store_true', help='Refresh website, source and relay while preserving existing phone releases')
    args = parser.parse_args()
    standalone = DIST / 'OpenSlopes.html'
    check(standalone.is_file() and MAPS, 'Build the client first')
    review = DIST / 'OpenSlopes-Klinovec.html'
    check(review.is_file() and review.read_bytes() ==
          standalone.read_bytes().replace(b'<html lang="en">', b'<html lang="en" data-resort="klinovec">', 1),
          'Stale or missing Klínovec review build')
    gallery = DIST / 'Klinovec-screens.html'
    check(gallery.is_file() and gallery.stat().st_size > 1000000, 'Rebuild the Klínovec screenshot gallery')
    portable = make_zip(DIST / 'OpenSlopes-Klinovec-review.zip', DIST, [review, gallery], 'OpenSlopes-Klinovec/')
    products = [standalone, review, gallery, portable, source(), site(), website_update(), relay()]
    if args.apk:
        products.append(android(args.apk))
    if args.simulator:
        products.append(simulator(args.simulator.resolve()))
    if args.website:
        for name in ('OpenSlopes-android.apk', 'OpenSlopes-iOS-Simulator.zip'):
            if (DIST / name).is_file():
                products.append(DIST / name)
    hashes = []
    for path in sorted(products):
        size = path.stat().st_size
        scale = f'{size / 1048576:.1f} MiB' if size >= 1048576 else f'{size / 1024:.1f} KiB'
        print(f'{path.name}  {scale}')
        hashes.append(hashlib.sha256(path.read_bytes()).hexdigest() + '  ' + path.name)
    (DIST / 'SHA256SUMS').write_text('\n'.join(hashes) + '\n', encoding='utf8')


if __name__ == '__main__':
    main()
