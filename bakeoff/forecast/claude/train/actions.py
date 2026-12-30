"""rollout.tsが分岐させた結果と、候補間の予測の差を比べる。分岐させた対局は学習から除く。"""
import glob
import json
import sys

import lightgbm as lgb
import numpy as np

from common import THREADS, Standardizer, apply, fit
from dataset import Dataset, blended_targets, chances_of, fit_outcome, outcome_loss, predict_outcome
from points import fit_points, predict_points

OUT, PHASE = sys.argv[1:3]
HELD_OUT_FOLD = 0
KINDS = ["win", "dealIn"]
data = Dataset(OUT)
inside = np.flatnonzero(data.fold != HELD_OUT_FOLD)
rows = [json.loads(line) for file in sorted(glob.glob(f"{OUT}/rollout-{PHASE}-*.jsonl")) for line in open(file)]
features = json.load(open(f"{OUT}/rollout-{PHASE}.json"))
_, state = np.unique([row["state"] for row in rows], return_inverse=True)
trials = {"win": np.array([row["wins"] for row in rows], float), "dealIn": np.array([row["dealIns"] for row in rows], float)}


class Candidates:
    x = np.array([[values[name] for name in data.names] for values in features], np.float32)
    exposure = x[:, data.names.index("exposure")]


every = np.arange(len(rows))
BASE = dict(hidden=(64, 32), epochs=4, seeds=3)
methods = {}
methods["ニューラルネット"] = predict_outcome(Candidates, every, *fit_outcome(data, inside, **BASE))
targets = blended_targets(data, inside, 0.3, hidden=(64, 32), epochs=4)
methods["次の予測 0.3 8回"] = predict_outcome(Candidates, every, *fit_outcome(data, inside, targets, **dict(BASE, epochs=8)))

scaler = Standardizer(data.x[inside])
z = scaler(data.x[inside])
unaware = [fit(z, outcome_loss(np.zeros(len(inside), np.float32), data.targets[inside]), 3, seed=seed, hidden=(64, 32), epochs=4) for seed in range(3)]
methods["即時放銃を分けない"] = np.mean([chances_of(apply(model, scaler(Candidates.x)), 0 * Candidates.exposure) for model in unaware], 0)
options = {"objective": "binary", "num_leaves": 7, "learning_rate": 0.03, "min_data_in_leaf": 500, "feature_fraction": 0.5,
           "bagging_fraction": 0.5, "bagging_freq": 1, "lambda_l2": 10, "num_threads": THREADS, "verbose": -1}
methods["木"] = np.stack([lgb.train(options, lgb.Dataset(data.x[inside], data.labels[kind][inside]), 250).predict(Candidates.x) for kind in KINDS], 1)
methods["ニューラルネット+木"] = (methods["ニューラルネット"][:, :2] + methods["木"]) / 2


def centered(values):
    sizes = np.bincount(state)
    if values.ndim == 1:
        return values - (np.bincount(state, values) / sizes)[state]
    return np.stack([centered(column) for column in values.T], 1)


states = state.max() + 1
print("局面", states, "候補", len(rows), "反復", trials["win"].shape[1])
random = np.random.default_rng(0)
picks = [np.bincount(random.integers(0, states, states), minlength=states) for _ in range(1000)]
for index, kind in enumerate(KINDS):
    outcomes = trials[kind]
    gaps = centered(outcomes)
    actual = gaps.mean(1)
    noise = gaps.var(1, ddof=1) / gaps.shape[1]
    spread = np.bincount(state, actual**2 - noise)
    print(kind, "分岐の平均", outcomes.mean().round(4), "候補間の真の標準偏差の概算", np.sqrt(max(0, spread.sum() / len(rows))).round(4))
    for name, chances in methods.items():
        predicted = centered(chances[:, index].astype(float))
        cross, own = np.bincount(state, predicted * actual), np.bincount(state, predicted**2)
        left = np.bincount(state, (predicted - actual) ** 2 - noise)
        slope = [cross @ pick / (own @ pick) for pick in picks]
        explained = [1 - left @ pick / (spread @ pick) for pick in picks]
        print(f"  {name:<16} 平均 {chances[:, index].mean():.4f}  予測差の標準偏差 {predicted.std():.4f}  傾き {cross.sum() / own.sum():.2f} [{np.quantile(slope, .025):.2f}, {np.quantile(slope, .975):.2f}]"
              f"  説明できた差 {1 - left.sum() / spread.sum():.2f} [{np.quantile(explained, .025):.2f}, {np.quantile(explained, .975):.2f}]  最大差 {np.abs(predicted).max():.2f}")

names = [row["action"]["type"] for row in rows]
types = np.array(["リーチ" if row["action"].get("riichi") else name for row, name in zip(rows, names)])
print("行動ごとの平均 (予測は'次の予測 0.3 8回')")
for name in np.unique(types):
    picked = types == name
    for index, kind in enumerate(KINDS):
        gap = methods["次の予測 0.3 8回"][picked, index] - trials[kind][picked].mean(1)
        print(f"  {name:<8} {kind:<6} n={picked.sum():4d} 予測 {methods['次の予測 0.3 8回'][picked, index].mean():.3f} 分岐の値 {trials[kind][picked].mean():.3f} 差 {gap.mean():+.3f} ± {1.96 * gap.std() / picked.sum() ** 0.5:.3f}")

chosen_wins = inside[data.win[inside] > 0]
expected = predict_points(Candidates, every, *fit_points(data, chosen_wins, seeds=3))
totals = np.array([sum(row["points"]) for row in rows])
wins = trials["win"].sum(1)
enough = wins >= 5
gap = expected[enough] - totals[enough] / wins[enough]
print("打点: 5回を超えて和了した候補", enough.sum(), "予測の平均", expected[enough].mean().round(), "分岐の平均", (totals[enough].sum() / wins[enough].sum()).round(), "相関", np.corrcoef(expected[enough], totals[enough] / wins[enough])[0, 1].round(2), "偏り", gap.mean().round())
