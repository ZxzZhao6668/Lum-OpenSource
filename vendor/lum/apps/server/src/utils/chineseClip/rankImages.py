import contextlib
import hashlib
import json
import os
import sqlite3
import sys
import warnings


def rank(request):
    # The model runtime lives in Lum's data directory, separate from Blender.
    sys.path.insert(0, sys.argv[1])
    import numpy as np
    import torch
    from cn_clip import clip
    from PIL import Image, ImageOps

    torch.set_num_threads(min(6, os.cpu_count() or 1))
    model, preprocess = clip.load_from_name(
        request["arch"], device="cpu", download_root=request["modelDir"]
    )
    model.eval()
    Image.MAX_IMAGE_PIXELS = 50_000_000
    warnings.simplefilter("error", Image.DecompressionBombWarning)

    def prepare_image(path):
        with Image.open(path) as image:
            return preprocess(ImageOps.exif_transpose(image))

    matches = []
    skipped = 0
    with torch.inference_mode(), sqlite3.connect(request["cachePath"]) as cache:
        cache.execute("CREATE TABLE IF NOT EXISTS images (key TEXT PRIMARY KEY, stamp TEXT NOT NULL, vector BLOB NOT NULL)")
        text = model.encode_text(clip.tokenize([request["query"]])).float()
        text = torch.nn.functional.normalize(text, dim=-1)[0].numpy()
        for item in request["images"]:
            path = item["path"]
            try:
                stat = os.stat(path)
                stamp = f"{stat.st_size}:{stat.st_mtime_ns}:{stat.st_ctime_ns}"
                key = hashlib.sha256(os.fsencode(os.path.normcase(path))).hexdigest()
                row = cache.execute("SELECT vector FROM images WHERE key=? AND stamp=?", (key, stamp)).fetchone()
                if row and len(row[0]) == text.size * 4:
                    vector = np.frombuffer(row[0], dtype="<f4")
                else:
                    image = prepare_image(path)
                    feature = model.encode_image(image.unsqueeze(0)).float()
                    vector = torch.nn.functional.normalize(feature, dim=-1)[0].numpy().astype("<f4")
                    cache.execute("INSERT OR REPLACE INTO images VALUES (?,?,?)", (key, stamp, vector.tobytes()))
                    cache.commit()
            except (OSError, ValueError, Image.DecompressionBombWarning, Image.DecompressionBombError):
                skipped += 1
                continue
            score = float(np.dot(text, vector))
            if np.isfinite(score):
                matches.append({"id": item["id"], "score": score})
            else:
                skipped += 1
    matches.sort(key=lambda item: item["score"], reverse=True)
    return {"matches": matches, "skipped": skipped}


if __name__ == "__main__":
    with contextlib.redirect_stdout(sys.stderr):
        result = rank(json.load(sys.stdin.buffer))
    print(json.dumps(result, allow_nan=False))
