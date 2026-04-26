import sys, os, traceback
print('CWD =', os.getcwd())
print('sys.path[0] =', sys.path[0])
print('Trying plain import...')
try:
    import improved_forecasting
    print('Imported without path tweak')
except Exception:
    print('Plain import failed:')
    traceback.print_exc()

print('\nNow adding backend/ to sys.path and retrying...')
sys.path.insert(0, os.path.abspath('backend'))
try:
    import importlib
    importlib.invalidate_caches()
    imp = importlib.import_module('improved_forecasting')
    print('Imported after adding backend:', imp)
    print('IMPROVED_FORECASTING_AVAILABLE=', getattr(imp, 'IMPROVED_FORECASTING_AVAILABLE', None))
except Exception:
    print('Import after adding backend failed:')
    traceback.print_exc()
