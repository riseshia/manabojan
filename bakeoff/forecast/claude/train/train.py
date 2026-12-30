"""採用した設定で束ごとに検証し、全データで配布用の重みを作る。"""
import json
import sys
from pathlib import Path

import numpy as np

from common import FOLDS, pack
from dataset import Dataset, blended_targets, fit_outcome, predict_outcome
from evaluate import calibration, cluster_mean, compare
from points import fit_points, predict_points

OUT = sys.argv[1]
OUTCOME = dict(hidden=(64, 32), epochs=8, seeds=5)
INNER = dict(hidden=(64, 32), epochs=4)
NEXT_SHARE = 0.3
POINTS = dict(seeds=5)


def train(data, rows):
    outcome = fit_outcome(data, rows, blended_targets(data, rows, NEXT_SHARE, **INNER), **OUTCOME)
    points = fit_points(data, rows[data.win[rows] > 0], **POINTS)
    return outcome, points


def packed(index, outcome, points):
    danger = json.load(open(f"{OUT}/danger-{index}.json"))
    return {**danger, "outcome": [pack(outcome[0], model) for model in outcome[1]], "points": [pack(points[0], model) for model in points[1]]}


data = Dataset(OUT)
chances = np.zeros((len(data.x), 3))
points = np.zeros(len(data.x))
for index in range(FOLDS):
    inside, outside = np.flatnonzero(data.fold != index), np.flatnonzero(data.fold == index)
    outcome_model, points_model = train(data, inside)
    chances[outside] = predict_outcome(data, outside, *outcome_model)
    points[outside] = predict_points(data, outside, *points_model)
    json.dump(packed(index, outcome_model, points_model), open(f"{OUT}/model-{index}.json", "w"))
np.column_stack([chances[:, :2], points]).astype("<f4").tofile(f"{OUT}/validation.bin")

shanten, wall, riichis = data["shanten"], data["wallCount"], data["riichis"]
slices = {
    "全体": riichis >= 0, "相手リーチなし": riichis == 0, "相手リーチあり": riichis > 0,
    "自分がリーチ": data["isRiichi"] > 0, "テンパイ": shanten == 0, "1シャンテン": shanten == 1, "2シャンテン": shanten == 2, "3シャンテン以上": shanten >= 3,
    "巡目 13+": wall >= 52, "巡目 7-12": (wall >= 28) & (wall < 52), "巡目 0-6": wall < 28,
    "東4局以降": data["isLast"] > 0, "東1-3局": data["isLast"] == 0,
    "鳴き": data["isCall"] > 0, "パス": data["isPass"] > 0, "カン": data["isKan"] > 0,
}
for kind, label in data.labels.items():
    table = np.load(f"{OUT}/explore.npz")[f"{kind}|表"]
    chance = chances[:, list(data.labels).index(kind)]
    print(kind)
    compare({"表": table, "採用": chance}, label, data.seeds, "表")
    calibration(label, chance, data.seeds, slices)
won = data.win > 0
print("打点")
for name, rows in slices.items():
    rows = rows & won
    if rows.sum() < 200:
        continue
    gap = (points - data.meta["winPoints"])[rows]
    error, half = cluster_mean(np.abs(gap), data.seeds[rows])
    bias, bias_half = cluster_mean(gap, data.seeds[rows])
    print(f"  {name:<14} 絶対誤差 {error:.0f} ± {half:.0f}  偏り {bias:+.0f} ± {bias_half:.0f}")

final = packed(FOLDS, *train(data, np.arange(len(data.x))))
Path(__file__).parent.parent.joinpath("weights.ts").write_text(
    'import type { PackedModel } from "./model.ts";\n\n'
    "// train/train.py が生成する。直接編集しない。\n"
    f"export const WEIGHTS: PackedModel = {json.dumps(final)};\n"
)
