import numpy as np
import torch

from common import Standardizer, apply, fit, fold_of, load

META = 9


class Dataset:
    def __init__(self, directory):
        names, table = load(directory, "chosen")
        self.meta = {name: table[:, index] for index, name in enumerate(names[:META])}
        self.x = table[:, META:]
        self.names = names[META:]
        self.seeds = self.meta["seed"]
        self.fold = fold_of(self.seeds)
        _, self.rounds = np.unique(self.seeds * 100 + self.meta["round"], return_inverse=True)
        self.win = self.meta["win"].copy()
        self.deal_in = self.meta["dealIn"].copy()
        self.labels = {"win": self.win, "dealIn": self.deal_in}
        self.exposure = self["exposure"].copy()
        self.targets = np.stack([self.win, self.deal_in, 1 - self.win - self.deal_in], 1).astype(np.float32)

    def __getitem__(self, name):
        return self.x[:, self.names.index(name)]


def chances_of(logits, exposure):
    """今ロンされる確率は別に学んだ値をそのまま使い、ニューラルネットは通った後の結果だけ学ぶ。"""
    later = np.exp(logits - logits.max(1, keepdims=True))
    later /= later.sum(1, keepdims=True)
    return np.stack([(1 - exposure) * later[:, 0], exposure + (1 - exposure) * later[:, 1], (1 - exposure) * later[:, 2]], 1)


def outcome_loss(exposure, targets):
    exposure, targets = torch.from_numpy(exposure), torch.from_numpy(targets)

    def loss(out, rows):
        later = torch.softmax(out, 1)
        now = exposure[rows]
        chances = torch.stack([(1 - now) * later[:, 0], now + (1 - now) * later[:, 1], (1 - now) * later[:, 2]], 1)
        return -(targets[rows] * torch.log(chances + 1e-7)).sum(1)

    return loss


def fit_outcome(data, rows, targets=None, seeds=1, **setting):
    """学習した標準化とニューラルネット群。rowsは学習に使う行番号"""
    scaler = Standardizer(data.x[rows])
    z = scaler(data.x[rows])
    loss = outcome_loss(data.exposure[rows], (data.targets if targets is None else targets)[rows])
    return scaler, [fit(z, loss, 3, seed=seed, **setting) for seed in range(seeds)]


def predict_outcome(data, rows, scaler, models):
    z = scaler(data.x[rows])
    return np.mean([chances_of(apply(model, z), data.exposure[rows]) for model in models], 0)


def blended_targets(data, inside, share, **setting):
    """結果一回分のノイズを減らすため、同じ人が同じ局で次に決定するときの予測を混ぜる。

    予測はその局を除いて学習したモデルのもの。inside外の結果は使わない。
    """
    predicted = data.targets.copy()
    for inner in np.unique(data.fold[inside]):
        rows = inside[data.fold[inside] != inner]
        out = inside[data.fold[inside] == inner]
        predicted[out] = predict_outcome(data, out, *fit_outcome(data, rows, **setting))
    order = inside[np.lexsort((data.meta["decision"][inside], data.meta["player"][inside], data.rounds[inside]))]
    key = data.rounds[order] * 4 + data.meta["player"][order]
    targets = data.targets.copy()
    for position in range(len(order) - 2, -1, -1):
        if key[position] != key[position + 1]:
            continue
        row, following = order[position], order[position + 1]
        targets[row] = share * predicted[following] + (1 - share) * targets[following]
    return targets
