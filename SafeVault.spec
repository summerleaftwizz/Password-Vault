# -*- mode: python ; coding: utf-8 -*-

from PyInstaller.utils.hooks import collect_all

_datas = [
    ('index.html', '.'),
    ('style.css', '.'),
    ('script.js', '.'),
    ('assets', 'assets'),
    ('vendor', 'vendor'),
]
_binaries = []
_hiddenimports = [
    'webview.platforms.winforms',
    'webview.platforms.edgechromium',
    'argon2',
    'argon2.low_level',
    '_cffi_backend',
    'vault_api',
    'vault_db',
    'vault_crypto',
    'vault_security',
]

for _pkg in ('zxcvbn', 'cryptography', 'argon2'):
    try:
        _d, _b, _h = collect_all(_pkg)
        _datas += _d
        _binaries += _b
        _hiddenimports += _h
    except Exception:
        pass

a = Analysis(
    ['app.py'],
    pathex=[],
    binaries=_binaries,
    datas=_datas,
    hiddenimports=list(dict.fromkeys(_hiddenimports)),
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='Сейф',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['icon.ico'],
)
