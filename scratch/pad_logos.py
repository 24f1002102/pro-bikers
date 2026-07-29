import os
from PIL import Image, ImageChops

source_files = {
    "cervelo.jpg": "C:\\Users\\sudhi\\.gemini\\antigravity-ide\\brain\\38c1a5ed-91ad-41ef-90a2-2ac4866aad88\\media__1785238425774.jpg",
    "wilier.jpg": "C:\\Users\\sudhi\\.gemini\\antigravity-ide\\brain\\38c1a5ed-91ad-41ef-90a2-2ac4866aad88\\media__1785238441369.jpg",
    "polygon.jpg": "C:\\Users\\sudhi\\.gemini\\antigravity-ide\\brain\\38c1a5ed-91ad-41ef-90a2-2ac4866aad88\\media__1785238471287.jpg",
    "surly.jpg": "C:\\Users\\sudhi\\.gemini\\antigravity-ide\\brain\\38c1a5ed-91ad-41ef-90a2-2ac4866aad88\\media__1785238485605.jpg",
    "pinarello.jpg": "C:\\Users\\sudhi\\.gemini\\antigravity-ide\\brain\\38c1a5ed-91ad-41ef-90a2-2ac4866aad88\\media__1785238491527.jpg"
}

dest_dir = "src/assets/brands/logo images"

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

for filename, src_path in source_files.items():
    if not os.path.exists(src_path):
        print(f"Source not found: {src_path}")
        continue
        
    im = Image.open(src_path)
    
    if filename == "cervelo.jpg":
        im = im.convert("RGB")
        pixels = im.load()
        for x in range(im.size[0]):
            for y in range(im.size[1]):
                r, g, b = pixels[x, y]
                if r > 235 and g > 235 and b > 235:
                    pixels[x, y] = (255, 255, 255)
    elif filename == "polygon.jpg":
        im = im.crop((0, 0, im.size[0], int(im.size[1] * 0.86)))
        
    im_trimmed = trim(im)
    
    # Adjust padding to increase the visual size of Pinarello, Polygon, and Surly
    if filename == "cervelo.jpg" or filename == "wilier.jpg":
        pad_x_pct = 0.25 
        pad_y_pct = 0.65 
    elif filename == "surly.jpg":
        pad_x_pct = 0.15 # Reduced from 0.25
        pad_y_pct = 0.40 # Reduced from 0.60
    elif filename == "pinarello.jpg":
        pad_x_pct = 0.15 # Reduced from 0.25
        pad_y_pct = 0.30 # Reduced from 0.50
    elif filename == "polygon.jpg":
        pad_x_pct = 0.18 # Reduced from 0.35
        pad_y_pct = 0.18 # Reduced from 0.35
        
    w, h = im_trimmed.size
    pad_x = int(w * pad_x_pct)
    pad_y = int(h * pad_y_pct)
    
    new_w = w + 2 * pad_x
    new_h = h + 2 * pad_y
    
    new_im = Image.new("RGB", (new_w, new_h), (255, 255, 255))
    new_im.paste(im_trimmed, (pad_x, pad_y))
    
    dest_path = os.path.join(dest_dir, filename)
    new_im.save(dest_path, "JPEG", quality=95)
    print(f"Processed and padded {filename}: trimmed={im_trimmed.size}, padded={new_im.size}")
