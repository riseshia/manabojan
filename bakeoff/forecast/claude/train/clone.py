"""AkaFoxの選択を真似るスコア。分岐点検用で、配布する予測には入らない。"""
import json
import sys

import numpy as np
import torch

from common import FOLDS, Standardizer, build, fold_of, load, pack

OUT = sys.argv[1]
names, table = load(OUT, "compared")
decision = np.unique(table[:, names.index("decision")].astype(np.float64) + table[:, 0].astype(np.float64) * 1e7, return_inverse=True)[1]
order = np.argsort(decision, kind="stable")
table, decision = table[order], decision[order]
x, chosen = table[:, 10:], table[:, names.index("isChosen")] > 0
fold = fold_of(table[:, 0])
inside = fold != 0
scaler = Standardizer(x[inside])
z = torch.from_numpy(scaler(x))
starts = np.flatnonzero(np.r_[True, decision[1:] != decision[:-1]])
sizes = np.diff(np.r_[starts, len(x)])
MOST = sizes.max()
slots = torch.from_numpy(np.where(np.arange(MOST) < sizes[:, None], starts[:, None] + np.arange(MOST), -1))
answer = torch.from_numpy(np.array([np.argmax(chosen[a:a + n]) for a, n in zip(starts, sizes)]))
is_training = torch.from_numpy(inside[starts])
torch.manual_seed(0)
model = build([x.shape[1], 64, 32, 1], 0.0)


def scores(rows):
    picked = slots[rows]
    out = model(z[picked.clamp(min=0)])[..., 0]
    return out.masked_fill(picked < 0, -1e9)


train_rows = torch.nonzero(is_training)[:, 0]
EPOCHS, BATCH = 12, 256
optimizer = torch.optim.AdamW(model.parameters(), lr=3e-3, weight_decay=1e-3)
schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, total_steps=EPOCHS * (len(train_rows) // BATCH + 1))
for _ in range(EPOCHS):
    for picked in torch.randperm(len(train_rows)).split(BATCH):
        rows = train_rows[picked]
        loss = torch.nn.functional.cross_entropy(scores(rows), answer[rows])
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        schedule.step()
with torch.no_grad():
    tests = torch.nonzero(~is_training)[:, 0]
    agrees = (scores(tests).argmax(1) == answer[tests]).numpy()
print("決定", len(starts), "検証ブロックでAkaFoxと同じ選択", agrees.mean().round(3))
json.dump(pack(scaler, model), open(f"{OUT}/clone.json", "w"))
