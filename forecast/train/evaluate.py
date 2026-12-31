import numpy as np

from common import log_loss


def cluster_mean(values, seeds, draws=1000):
    """決定ごとに同じ重みの平均と、対局単位で再抽出した95%区間の半幅"""
    _, groups = np.unique(seeds, return_inverse=True)
    totals = np.bincount(groups, values)
    sizes = np.bincount(groups)
    picks = np.random.default_rng(0).integers(0, len(sizes), (draws, len(sizes)))
    means = totals[picks].sum(1) / sizes[picks].sum(1)
    low, high = np.quantile(means, [0.025, 0.975])
    return totals.sum() / sizes.sum(), (high - low) / 2


def compare(methods, label, seeds, reference):
    print(f"  {'手法':<14} 損失 (95%)            {reference}比")
    base = log_loss(label, methods[reference])
    for name, chance in methods.items():
        loss = log_loss(label, chance)
        mean, half = cluster_mean(loss, seeds)
        gap, gap_half = cluster_mean(loss - base, seeds)
        print(f"  {name:<14} {mean:.4f} ± {half:.4f}   {gap:+.4f} ± {gap_half:.4f}")


def calibration(label, chance, seeds, slices, edges=(0, 0.03, 0.07, 0.12, 0.2, 0.35, 0.55, 1.01)):
    for name, rows in slices.items():
        gap, half = cluster_mean((chance - label)[rows], seeds[rows])
        actual = label[rows].mean()
        print(f"  {name:<14} n={rows.sum():6d} 予測 {actual + gap:.3f} 実際 {actual:.3f} 差 {gap:+.3f} ± {half:.3f}")
    for low, high in zip(edges, edges[1:]):
        rows = (chance >= low) & (chance < high)
        if rows.sum() < 200:
            continue
        gap, half = cluster_mean((chance - label)[rows], seeds[rows])
        actual = label[rows].mean()
        print(f"  {low:.2f}-{high:.2f}      n={rows.sum():6d} 予測 {actual + gap:.3f} 実際 {actual:.3f} 差 {gap:+.3f} ± {half:.3f}")
