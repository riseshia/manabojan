"""ニューラルネットの大きさと学習設定、次の決定の予測を混ぜた目標を比べる。"""
import sys

import numpy as np

from common import FOLDS
from dataset import Dataset, blended_targets, fit_outcome, predict_outcome
from evaluate import compare

data = Dataset(sys.argv[1])
BASE = dict(hidden=(64, 32), epochs=4)
SETTINGS = {
    "基準": BASE,
    "2回": dict(BASE, epochs=2),
    "8回": dict(BASE, epochs=8),
    "128-64": dict(BASE, hidden=(128, 64)),
    "128-64 ドロップ 0.3": dict(BASE, hidden=(128, 64), dropout=0.3),
    "低速": dict(BASE, lr=7e-4),
    "ブロック 5個": dict(BASE, seeds=5),
}


results = {"win": {}, "dealIn": {}}
def put(name, rows, chances):
    for index, kind in enumerate(results):
        results[kind].setdefault(name, np.zeros(len(data.x)))[rows] = chances[:, index]

for index in range(FOLDS):
    inside, outside = np.flatnonzero(data.fold != index), np.flatnonzero(data.fold == index)
    for name, setting in SETTINGS.items():
        put(name, outside, predict_outcome(data, outside, *fit_outcome(data, inside, **setting)))
    for share in (0.1, 0.3):
        targets = blended_targets(data, inside, share, **BASE)
        put(f"次の予測 {share}", outside, predict_outcome(data, outside, *fit_outcome(data, inside, targets, **BASE)))
        put(f"次の予測 {share} 8回", outside, predict_outcome(data, outside, *fit_outcome(data, inside, targets, **dict(BASE, epochs=8))))
    print("ブロック", index, flush=True)
for kind, label in data.labels.items():
    print(kind)
    compare(results[kind], label, data.seeds, "基準")
