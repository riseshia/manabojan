"""基準線と複数の手法を同じ対局の束で比べる。結果の要点はREADME.mdの表にある。"""
import sys

import lightgbm as lgb
import numpy as np
from sklearn.linear_model import LogisticRegression

from common import FOLDS, THREADS, Standardizer
from dataset import Dataset, fit_outcome, predict_outcome
from evaluate import compare

OUT = sys.argv[1]
data = Dataset(OUT)
x, fold = data.x, data.fold
print("決定", len(x), "局", data.rounds.max() + 1, "特徴量", x.shape[1])


def table_baseline(label, inside):
    turn = np.digitize(data["wallCount"] // 4, [4, 7, 10, 13])
    cell = np.minimum(data["shanten"], 4) * 20 + (data["riichis"] > 0) * 10 + data["isRiichi"] * 100 + turn
    cell = cell.astype(int)
    sums = np.bincount(cell[inside], label[inside], 300)
    sizes = np.bincount(cell[inside], minlength=300)
    prior = label[inside].mean()
    return ((sums + prior * 100) / (sizes + 100))[cell]


networks = {
    "ニューラルネット 32": dict(hidden=(32,), epochs=4),
    "ニューラルネット 64-32": dict(hidden=(64, 32), epochs=4),
    "ニューラルネット 64-32 強": dict(hidden=(64, 32), epochs=3, decay=1.0, dropout=0.3),
}
results = {"win": {}, "dealIn": {}}
def put(kind, name, rows, chance):
    results[kind].setdefault(name, np.zeros(len(x)))[rows] = chance

for index in range(FOLDS):
    inside, outside = fold != index, fold == index
    scaler = Standardizer(x[inside])
    z = scaler(x)
    for kind, label in data.labels.items():
        put(kind, "平均", outside, label[inside].mean())
        put(kind, "表", outside, table_baseline(label, inside)[outside])
        logistic = LogisticRegression(max_iter=300, C=0.01).fit(z[inside], label[inside])
        put(kind, "ロジスティック", outside, logistic.predict_proba(z[outside])[:, 1])
        for name, leaves, rounds_count in [("木 7葉", 7, 250), ("木 15葉", 15, 200)]:
            options = {"objective": "binary", "num_leaves": leaves, "learning_rate": 0.03, "min_data_in_leaf": 500, "feature_fraction": 0.5,
                       "bagging_fraction": 0.5, "bagging_freq": 1, "lambda_l2": 10, "num_threads": THREADS, "verbose": -1}
            put(kind, name, outside, lgb.train(options, lgb.Dataset(x[inside], label[inside]), rounds_count).predict(x[outside]))
    for name, setting in networks.items():
        rows = np.flatnonzero(outside)
        chances = predict_outcome(data, rows, *fit_outcome(data, np.flatnonzero(inside), **setting))
        put("win", name, outside, chances[:, 0])
        put("dealIn", name, outside, chances[:, 1])
for kind, label in data.labels.items():
    results[kind]["ニューラルネット+木"] = (results[kind]["ニューラルネット 64-32"] + results[kind]["木 7葉"]) / 2
    print(kind)
    compare(results[kind], label, data.seeds, "表")
np.savez(f"{OUT}/explore.npz", **{f"{kind}|{name}": value for kind, methods in results.items() for name, value in methods.items()})
