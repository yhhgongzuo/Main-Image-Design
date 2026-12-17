"""Deterministic inspection, preparation and approved composite cropping."""
import hashlib
import io
import json
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from statistics import median
from PIL import Image, ImageCms, ImageDraw, ImageOps


def inspect(file):
    raw = Path(file).read_bytes()
    with Image.open(io.BytesIO(raw)) as image:
        image.load()  # Reject truncated/corrupt images, not just bad headers.
        fmt = image.format
        oriented = ImageOps.exif_transpose(image).convert("RGBA")
        pixel_hash = hashlib.sha256(str(oriented.size).encode() + oriented.tobytes()).hexdigest()
        return dict(width=oriented.width, height=oriented.height, format=fmt,
                    bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(), pixel_sha256=pixel_hash)


def load_rgb(source):
    with Image.open(source) as image:
        oriented = ImageOps.exif_transpose(image)
        alpha = oriented.convert("RGBA").getchannel("A")
        profile = oriented.info.get("icc_profile")
        if profile:
            original = oriented if oriented.mode in ("RGB", "CMYK", "LAB") else oriented.convert("RGB")
            rgb = ImageCms.profileToProfile(original, io.BytesIO(profile), ImageCms.createProfile("sRGB"), outputMode="RGB")
        else:
            rgb = oriented.convert("RGB")
        if alpha.getextrema()[0] != 255:
            white = Image.new("RGB", rgb.size, "white")
            white.paste(rgb, mask=alpha)
            rgb = white
        return rgb


def fit_canvas(image, dimensions, white=False, extend=False):
    scale = min(dimensions[0] / image.width, dimensions[1] / image.height)
    size = tuple(max(1, min(n, round(s * scale))) for n, s in zip(dimensions, image.size))
    resized = image.resize(size, Image.Resampling.LANCZOS) if extend else ImageOps.contain(image, dimensions, Image.Resampling.LANCZOS)
    if resized.size == dimensions:
        return resized
    # Match the existing edge colour where the original aspect needs breathing room.
    thumb = resized.resize((16, 16))
    samples = [thumb.getpixel(p) for i in range(16) for p in ((i, 0), (i, 15), (0, i), (15, i))]
    background = (255, 255, 255) if white else tuple(int(median(c)) for c in zip(*samples))
    canvas = Image.new("RGB", dimensions, background)
    x = (canvas.width - resized.width) // 2
    y = (canvas.height - resized.height) // 2
    canvas.paste(resized, (x, y))
    if extend and not white:
        right = canvas.width - x - resized.width
        bottom = canvas.height - y - resized.height
        if x and x <= resized.width:
            canvas.paste(ImageOps.mirror(resized.crop((0, 0, x, resized.height))), (0, y))
        if right and right <= resized.width:
            canvas.paste(ImageOps.mirror(resized.crop((resized.width-right, 0, resized.width, resized.height))), (x+resized.width, y))
        if y and y <= resized.height:
            canvas.paste(ImageOps.flip(resized.crop((0, 0, resized.width, y))), (x, 0))
        if bottom and bottom <= resized.height:
            canvas.paste(ImageOps.flip(resized.crop((0, resized.height-bottom, resized.width, resized.height))), (x, y+resized.height))
    return canvas


def export_listing(request):
    image = load_rgb(request["source"])
    if request.get("crop"):
        image = image.crop(tuple(request["crop"]))
    slot = request["slot"]
    target = (slot["width"], slot["height"])
    if request.get("strict_crop"):
        if abs(image.width * target[1] - image.height * target[0]) > max(target):
            raise ValueError("Detail export requires a matching generated canvas or a verified crop")
        result = ImageOps.fit(image, target, method=Image.Resampling.LANCZOS)
    else:
        result = fit_canvas(image, target, request.get("white", False))
    return encode_listing(result, slot, request["destination"])


def encode_listing(result, slot, destination):
    format_name = slot["format"]
    max_bytes = slot.get("max_bytes")
    qualities = range(95, 29, -5) if format_name == "JPEG" else [95]
    for quality in qualities:
        data = io.BytesIO()
        if format_name == "JPEG":
            result.save(data, format="JPEG", quality=quality, optimize=True, subsampling=0)
        elif format_name == "PNG":
            result.save(data, format="PNG", optimize=True)
        else:
            raise ValueError("Unsupported export format")
        if max_bytes is None or data.tell() <= max_bytes:
            with Path(destination).open("xb") as output:
                output.write(data.getvalue())
            return inspect(destination)
    raise ValueError("Cannot fit the file budget with the selected format and dimensions")


def main(request):
    if request["action"] == "board_regions":
        base, draft = load_rgb(request["base"]), load_rgb(request["source"])
        if base.size != draft.size:
            raise ValueError("整板尺寸不一致，请保留旧稿并报告，禁止逐格重生")
        mask = Image.new("L", base.size)
        draw = ImageDraw.Draw(mask)
        for region in request["regions"]:
            draw.polygon([tuple(p) for p in region["polygon"]], fill=255)
        result = Image.composite(draft, base, mask)
        target = Path(request["destination"])
        if target.exists():
            if load_rgb(target).tobytes() != result.tobytes():
                raise ValueError("本次整板合成结果冲突")
        else:
            result.save(target, format="PNG")
        return inspect(target)
    if request["action"] == "export_listing":
        return export_listing(request)
    if request["action"] == "basic_module":
        slot = request["slot"]
        result = Image.new("RGB", (slot["width"], slot["height"]))
        band = (result.width, result.height // 2)
        for row, (source, box) in enumerate(zip(request["sources"], request["boxes"])):
            screen = load_rgb(source).crop(box)
            if not request.get("proof") and abs(screen.width * band[1] - screen.height * band[0]) > max(band):
                raise ValueError("Basic A+ needs a verified wide content band from each screen")
            result.paste(ImageOps.fit(screen, band, method=Image.Resampling.LANCZOS), (0, row * band[1]))
        return encode_listing(result, slot, request["destination"])
    if request["action"] == "crop_boxes":
        with Image.open(request["source"]) as original:
            image = ImageOps.exif_transpose(original)
            for box, destination in zip(request["boxes"], request["destinations"]):
                with Path(destination).open("xb") as output:
                    image.crop(box).save(output, format="PNG", icc_profile=image.info.get("icc_profile"))
        return [inspect(p) for p in request["destinations"]]
    if request["action"] == "reading_proof":
        page = Image.new("RGB", tuple(request["size"]))
        for source, bounds, target in zip(request["sources"], request["source_boxes"], request["target_boxes"]):
            left, top, right, bottom = target
            region = load_rgb(source).crop(bounds)
            # The caller already checked the full content bounds. Remove only rounding/edge slack.
            tile = ImageOps.fit(region, (right-left, bottom-top), method=Image.Resampling.LANCZOS)
            page.paste(tile, (left, top))
        with Path(request["destination"]).open("xb") as output:
            page.save(output, format="PNG")
        return inspect(request["destination"])
    if request["action"] == "sheet_reading_preview":
        image = load_rgb(request["source"])
        tiles = [image.crop(box) for box in request["boxes"]]
        width = max(tile.width for tile in tiles)
        heights = [max(1, round(tile.height * width / tile.width)) for tile in tiles]
        page = Image.new("RGB", (width, sum(heights)))
        top = 0
        for tile, height in zip(tiles, heights):
            if tile.size != (width, height):
                tile = tile.resize((width, height), Image.Resampling.LANCZOS)
            page.paste(tile, (0, top))
            top += height
        with Path(request["destination"]).open("xb") as output:
            page.save(output, format="PNG")
        return inspect(request["destination"])
    if request["action"] == "detail_scale":
        # Compatibility for already-claimed pre-3.25 detail jobs.
        source = load_rgb(request["source"])
        target = tuple(request["size"])
        core = tuple(request["core"])
        result = fit_canvas(source.crop(core), target, extend=True) if request.get("fit") else \
            source.resize(target, Image.Resampling.LANCZOS, box=core)
        with Path(request["destination"]).open("xb") as output:
            result.save(output, format="PNG")
        return inspect(request["destination"])
    if request["action"] == "join_detail":
        width, height = request["size"]
        page = Image.new("RGB", (width, height))
        top = 0
        for source in request["sources"]:
            tile = load_rgb(source)
            if tile.width != width or top + tile.height > height:
                raise ValueError("Detail segment geometry changed")
            page.paste(tile, (0, top))
            top += tile.height
        if top != height:
            raise ValueError("Detail segments do not cover the page")
        with Path(request["destination"]).open("xb") as output:
            page.save(output, format="PNG")
        return inspect(request["destination"])
    if request["action"] == "detail_board":
        image = load_rgb(request["source"])
        canvas = Image.new("RGB", tuple(request["size"]), "white")
        for source_box, target_box in zip(request["source_boxes"], request["target_boxes"]):
            l, t, r, b = target_box
            canvas.paste(fit_canvas(image.crop(source_box), (r - l, b - t)), (l, t))
        with Path(request["destination"]).open("xb") as output:
            canvas.save(output, format="PNG")
        return inspect(request["destination"])
    if request["action"] == "read_docx":
        with zipfile.ZipFile(request["source"]) as archive:
            doc = ET.fromstring(archive.read("word/document.xml"))
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        return {"text": "\n".join("".join(p.itertext()) for p in doc.findall(".//w:p", ns))}
    if request["action"] == "inspect":
        return [inspect(file) for file in request["files"]]
    if request["action"] == "hd_render":
        mode = request["mode"]
        with Image.open(request["basis"]) as original:
            base = ImageOps.exif_transpose(original).convert("RGBA")
        if base.width != base.height:
            raise ValueError("HD composition requires a square design basis")
        side = max(base.width, 2048)
        if mode == "region":
            with Image.open(request["candidate"]) as image:
                candidate = ImageOps.exif_transpose(image).convert("RGBA")
            if candidate.width != candidate.height:
                raise ValueError("Cannot register a non-square edit to a square crop")
            side = max(side, candidate.width)
            if candidate.width != side:
                candidate = candidate.resize((side, side), Image.Resampling.LANCZOS)
            mask = Image.new("L", (side, side), 0)
            draw = ImageDraw.Draw(mask)
            for vertices in request["polygons"]:
                draw.polygon([(round(x*(side-1)), round(y*(side-1))) for x,y in vertices], fill=255)
            result = Image.composite(candidate, base.resize((side,side), Image.Resampling.LANCZOS), mask)
        elif mode == "white_source":
            with Image.open(request["original"]) as image:
                product = ImageOps.exif_transpose(image).convert("RGBA")
            left,top,right,bottom = [round(v*side) for v in request["box"]]
            ratio = min((right-left)/product.width, (bottom-top)/product.height)
            product = product.resize((max(1,round(product.width*ratio)), max(1,round(product.height*ratio))), Image.Resampling.LANCZOS)
            result = Image.new("RGBA", (side,side), "white")
            result.alpha_composite(product, ((left+right-product.width)//2, (top+bottom-product.height)//2))
        elif mode == "scale":
            result = base.resize((side,side), Image.Resampling.LANCZOS)
        else:
            raise ValueError("Unknown HD render mode")
        with Path(request["destination"]).open("xb") as output:
            result.save(output, format="PNG")
        return inspect(request["destination"])
    if request["action"] == "split":
        with Image.open(request["source"]) as image:
            image.load()
            image = ImageOps.exif_transpose(image)
            width, height = image.size
            if width * 3 != height * 2 or width % 2 or height % 3:
                raise ValueError("Composite must contain an exact 2x3 square grid; never stretch")
            destinations = [Path(p) for p in request["destinations"]]
            if len(destinations) != 6 or len(set(destinations)) != 6 or any(p.exists() for p in destinations):
                raise ValueError("Need six unique, unused crop paths")
            side = width // 2
            for i, dest in enumerate(destinations):
                left, top = (i % 2) * side, (i // 2) * side
                with dest.open("xb") as output:
                    image.crop((left, top, left + side, top + side)).save(output, format="PNG")
        return [inspect(p) for p in destinations]
    source, dest = Path(request["source"]), Path(request["destination"])
    if dest.exists():
        raise ValueError("Destination exists; refusing overwrite")
    with Image.open(source) as image:
        image.load()
        image = ImageOps.exif_transpose(image)
        if request["action"] == "prepare":
            image.thumbnail((request["max_side"], request["max_side"]), Image.Resampling.LANCZOS)
        elif request["action"] != "save_png":
            raise ValueError("Unknown image action")
        # Keep aspect, color channels and alpha; no crop, collage, retouch, or upscale.
        image = image.convert("RGBA") if "A" in image.getbands() else image.convert("RGB")
        with dest.open("xb") as output:
            image.save(output, format="PNG", icc_profile=image.info.get("icc_profile"))
    return inspect(dest)


if __name__ == "__main__":
    try:
        print(json.dumps(main(json.load(sys.stdin)), ensure_ascii=True))
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
