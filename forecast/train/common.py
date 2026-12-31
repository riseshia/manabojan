import base64
import glob
import json
import os

os.environ["CUDA_VISIBLE_DEVICES"] = ""

import numpy as np
import torch

FOLDS = 5
THREADS = int(os.environ.get("THREADS", 5))
INPUT_LIMIT = 6.0
torch.set_num_threads(THREADS)


def load(directory, name):
    names = json.load(open(f"{directory}/{name}.json"))
    count = len(glob.glob(f"{directory}/{name}-[0-9]*.bin"))
    rows = [np.fromfile(f"{directory}/{name}-{i}.bin", dtype=np.float32).reshape(-1, len(names)) for i in range(count)]
    return names, np.concatenate(rows)


def fold_of(seeds):
    return seeds.astype(int) % FOLDS


class Standardizer:
    def __init__(self, x):
        self.mean = x.mean(0).astype(np.float32)
        std = x.std(0).astype(np.float32)
        # ほぼ常に同じ値の入力がまれに変わったとき、出力が跳ねないようにする。
        self.scale = np.maximum(std, 0.05).astype(np.float32)

    def __call__(self, x):
        return np.clip((x - self.mean) / self.scale, -INPUT_LIMIT, INPUT_LIMIT)


def build(sizes, dropout):
    layers = []
    for index in range(len(sizes) - 1):
        layers.append(torch.nn.Linear(sizes[index], sizes[index + 1]))
        if index < len(sizes) - 2:
            layers += [torch.nn.SiLU(), torch.nn.Dropout(dropout)]
    return torch.nn.Sequential(*layers)


def fit(x, loss_of, outputs, hidden=(64, 32), epochs=8, lr=2e-3, decay=1e-2, dropout=0.1, batch=2048, seed=0, on_epoch=None):
    """loss_of(出力, 行番号)は行ごとの損失。標準化したxを受け取る"""
    torch.manual_seed(seed)
    model = build([x.shape[1], *hidden, outputs], dropout)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=decay)
    x = torch.from_numpy(x)
    steps = epochs * (len(x) // batch + 1)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, lr, total_steps=steps)
    for epoch in range(epochs):
        model.train()
        for rows in torch.randperm(len(x)).split(batch):
            loss = loss_of(model(x[rows]), rows).mean()
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            schedule.step()
        if on_epoch:
            on_epoch(epoch, model.eval())
    return model.eval()


def apply(model, x):
    with torch.no_grad():
        return torch.cat([model(part) for part in torch.from_numpy(x).split(65536)]).numpy()


def pack(standardizer, model):
    linears = [layer for layer in model if isinstance(layer, torch.nn.Linear)]
    parts = [standardizer.mean, standardizer.scale]
    for layer in linears:
        parts += [layer.weight.detach().numpy().ravel(), layer.bias.detach().numpy()]
    sizes = [linears[0].in_features] + [layer.out_features for layer in linears]
    return {"sizes": sizes, "data": base64.b64encode(np.concatenate(parts).astype("<f4").tobytes()).decode()}


def sigmoid(value):
    return 1 / (1 + np.exp(-value))


def log_loss(label, chance):
    chance = np.clip(chance, 1e-6, 1 - 1e-6)
    return -(label * np.log(chance) + (1 - label) * np.log(1 - chance))
