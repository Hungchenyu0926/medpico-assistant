import csv
import json
import math
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_PATH = ROOT / "ml" / "sample_train.csv"
MODEL_PATH = ROOT / "ml" / "model.json"

TOKEN_RE = re.compile(r"[^a-z0-9\u4e00-\u9fff]+", re.IGNORECASE)


def tokenize(text: str):
    text = (text or "").lower()
    text = TOKEN_RE.sub(" ", text)
    return [t for t in text.split() if t]


def load_samples(path: Path):
    samples = []
    with path.open("r", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            label = 1 if str(row.get("label", "0")).strip() == "1" else 0
            text = row.get("text", "")
            samples.append((text, label))
    return samples


def train_naive_bayes(samples, max_vocab=500):
    pos_counts = Counter()
    neg_counts = Counter()
    total_pos = 0
    total_neg = 0

    for text, label in samples:
        tokens = tokenize(text)
        if label == 1:
            pos_counts.update(tokens)
            total_pos += len(tokens)
        else:
            neg_counts.update(tokens)
            total_neg += len(tokens)

    vocab = [term for term, _ in (pos_counts + neg_counts).most_common(max_vocab)]
    vocab_set = set(vocab)

    weights = []
    v = len(vocab)
    for term in vocab:
        pos = pos_counts[term] + 1
        neg = neg_counts[term] + 1
        weight = math.log(pos / (total_pos + v)) - math.log(neg / (total_neg + v))
        weights.append(weight)

    bias = math.log((len([s for s in samples if s[1] == 1]) + 1) / (len([s for s in samples if s[1] == 0]) + 1))
    return {"vocab": vocab, "weights": weights, "bias": bias}


def main():
    samples = load_samples(DATA_PATH)
    if not samples:
        raise SystemExit("No training samples found.")
    model = train_naive_bayes(samples)
    MODEL_PATH.write_text(json.dumps(model, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved model to {MODEL_PATH}")


if __name__ == "__main__":
    main()
