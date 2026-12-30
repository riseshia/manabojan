"""相手のテンパイと牌ごとのロン確率。対局の束ごとにその束を除いて学習したモデルを残す。"""
import json
import sys

import lightgbm as lgb
import numpy as np
import torch
from sklearn.metrics import roc_auc_score

from common import FOLDS, THREADS, Standardizer, apply, fit, fold_of, load, log_loss, pack, sigmoid

OUT = sys.argv[1]
SHOULD_COMPARE = "--compare" in sys.argv
SETTINGS = {
    "tenpai": {"file": "threats", "hidden": (32, 16), "epochs": 6},
    "tile": {"file": "tiles", "hidden": (48, 24), "epochs": 5},
}


def train(x, y, setting):
    scaler = Standardizer(x)
    labels = torch.from_numpy(y)
    loss = lambda out, rows: torch.nn.functional.binary_cross_entropy_with_logits(out[:, 0], labels[rows], reduction="none")
    return scaler, fit(scaler(x), loss, 1, setting["hidden"], setting["epochs"], dropout=0.0, batch=4096)


packed = [{} for _ in range(FOLDS + 1)]
for name, setting in SETTINGS.items():
    names, table = load(OUT, setting["file"])
    x, y, fold = table[:, 3:], table[:, 2].copy(), fold_of(table[:, 0])
    predicted = np.zeros(len(y))
    trees = np.zeros(len(y))
    for index in range(FOLDS + 1):
        inside = fold != index
        scaler, model = train(x[inside], y[inside], setting)
        packed[index][name] = pack(scaler, model)
        if index == FOLDS:
            continue
        predicted[~inside] = sigmoid(apply(model, scaler(x[~inside]))[:, 0])
        if SHOULD_COMPARE:
            options = {"objective": "binary", "num_leaves": 31, "learning_rate": 0.05, "min_data_in_leaf": 300, "num_threads": THREADS, "verbose": -1}
            trees[~inside] = lgb.train(options, lgb.Dataset(x[inside], y[inside]), 300).predict(x[~inside])
    print(name, len(y), "比率", y.mean().round(4), "基本", log_loss(y, y.mean()).mean().round(5))
    for label, chance in [("ニューラルネット", predicted), ("木", trees)][: 2 if SHOULD_COMPARE else 1]:
        print(" ", label, "損失", log_loss(y, chance).mean().round(5), "AUC", round(roc_auc_score(y, chance), 4))
    edges = np.quantile(predicted, [0, 0.5, 0.75, 0.9, 0.97, 0.99, 1])
    for low, high in zip(edges, edges[1:]):
        rows = (predicted >= low) & (predicted <= high)
        print(f"  {low:.4f}-{high:.4f} 予測 {predicted[rows].mean():.4f} 実際 {y[rows].mean():.4f}")

for index, networks in enumerate(packed):
    json.dump(networks, open(f"{OUT}/danger-{index}.json", "w"))
