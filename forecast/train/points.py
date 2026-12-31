"""和了した場合の平均打点。和了した人の決定のみ使う。"""
import sys

import lightgbm as lgb
import numpy as np
import torch
from sklearn.linear_model import Ridge

from common import FOLDS, THREADS, Standardizer, apply, fit
from dataset import Dataset
from evaluate import cluster_mean

# 指数をかける出力なので、ドロップアウトを使うと推論時に平均が低く出る。
SETTING = dict(hidden=(64, 32), epochs=6, dropout=0.0, decay=0.1, batch=512, lr=2e-3)
UNIT = 1000


def fit_points(data, rows, seeds=1, **setting):
    """指数をかけた出力のポアソン逸脱度。負の値が出ず、学習データの平均と予測の平均が合う。"""
    scaler = Standardizer(data.x[rows])
    points = torch.from_numpy(data.meta["winPoints"][rows] / UNIT)
    loss = lambda out, picked: torch.exp(out[:, 0]) - points[picked] * out[:, 0]
    z = scaler(data.x[rows])
    return scaler, [fit(z, loss, 1, seed=seed, **{**SETTING, **setting}) for seed in range(seeds)]


def predict_points(data, rows, scaler, models):
    z = scaler(data.x[rows])
    return np.mean([np.exp(apply(model, z)[:, 0]) for model in models], 0) * UNIT


if __name__ == "__main__":
    data = Dataset(sys.argv[1])
    actual = data.meta["winPoints"]
    won = data.win > 0
    results = {}
    def put(name, rows, value):
        results.setdefault(name, np.zeros(len(data.x)))[rows] = value

    for index in range(FOLDS):
        inside, outside = np.flatnonzero(won & (data.fold != index)), np.flatnonzero(won & (data.fold == index))
        put("平均", outside, actual[inside].mean())
        cell = (np.minimum(data["shanten"], 3) * 4 + data["isClosed"] * 2 + data["isRiichi"]).astype(int)
        sums, sizes = np.bincount(cell[inside], actual[inside], 20), np.bincount(cell[inside], minlength=20)
        put("表", outside, ((sums + actual[inside].mean()) / (sizes + 1))[cell[outside]])
        scaler = Standardizer(data.x[inside])
        put("リッジ", outside, Ridge(alpha=100).fit(scaler(data.x[inside]), actual[inside]).predict(scaler(data.x[outside])))
        options = {"objective": "gamma", "num_leaves": 7, "learning_rate": 0.03, "min_data_in_leaf": 300, "feature_fraction": 0.5,
                   "bagging_fraction": 0.5, "bagging_freq": 1, "lambda_l2": 10, "num_threads": THREADS, "verbose": -1}
        put("木", outside, lgb.train(options, lgb.Dataset(data.x[inside], actual[inside]), 200).predict(data.x[outside]))
        put("ニューラルネット", outside, predict_points(data, outside, *fit_points(data, inside)))
        put("ニューラルネット 5個", outside, predict_points(data, outside, *fit_points(data, inside, seeds=5)))
    results["ニューラルネット+木"] = (results["ニューラルネット"] + results["木"]) / 2
    rows = np.flatnonzero(won)
    seeds = data.seeds[rows]
    print("和了した決定", len(rows), "和了", len(np.unique(data.rounds[rows])))
    for name, value in results.items():
        error, half = cluster_mean(np.abs(value - actual)[rows], seeds)
        bias, bias_half = cluster_mean((value - actual)[rows], seeds)
        square, _ = cluster_mean((value - actual)[rows] ** 2, seeds)
        print(f"  {name:<10} 絶対誤差 {error:.0f} ± {half:.0f}  偏り {bias:+.0f} ± {bias_half:.0f}  RMSE {square ** 0.5:.0f}")
