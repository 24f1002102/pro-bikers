import os
from PIL import Image, ImageChops

dest_dir = "src/assets/brands/logo images"
new_images = ["look.jpg", "marin.jpg", "merida.jpg"]

def trim(im, tolerance=15):
    if im.mode != "RGB":
        im = im.convert("RGB")
    bg_color = im.getpixel((0, 0))
    bg = Image.new("RGB", im.size, bg_color)
    diff = ImageChops.difference(im, bg)
    diff = diff.convert("L")
    diff = diff.point(lambda p: 255 if p > tolerance else 0)
    bbox = diff.getbbox()
    if bbox:
        return im.crop(bbox)
    return im

for filename in new_images:
    path = os.path.join(dest_dir, filename)
    if not os.path.exists(path):
        print(f"File not found: {path}")
        continue
        
    im = Image.open(path)
    im_trimmed = trim(im)
    
    aspect = im_trimmed.size[0] / im_trimmed.size[1]
    print(f"{filename} trimmed size: {im_trimmed.size} aspect: {aspect:.2f}")
    
    # Decide padding based on aspect
    if aspect > 3.0:
        # Very wide wordmark
        pad_x_pct = 0.15
        pad_y_pct = 0.40
    elif aspect > 1.8:
        # Medium wordmark
        pad_x_pct = 0.15
        pad_y_pct = 0.30
    else:
        # Square/balanced logo
        pad_x_pct = 0.18
        pad_y_pct = 0.18
        
    w, h = im_trimmed.size
    pad_x = int(w * pad_x_pct)
    pad_y = int(h * pad_y_pct)
    
    new_w = w + 2 * pad_x
    new_h = h + 2 * pad_y
    
    new_im = Image.new("RGB", (new_w, new_h), (255, 255, 255))
    new_im.paste(im_trimmed, (pad_x, pad_y))
    
    new_im.save(path, "JPEG", quality=95)
    print(f"Padded {filename} to size: {new_im.size}")
