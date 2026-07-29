import os
from PIL import Image, ImageChops

def trim(im, border_color=(255, 255, 255), tolerance=10):
    # If the image is not RGB, convert it
    if im.mode != "RGB":
        im = im.convert("RGB")
    
    # Find background color. Let's assume it's white or near-white.
    # We can also detect it by taking the top-left pixel
    bg_color = im.getpixel((0, 0))
    print(f"Detected background color: {bg_color}")
    
    # Create a background image with the detected background color
    bg = Image.new("RGB", im.size, bg_color)
    
    # Find difference
    diff = ImageChops.difference(im, bg)
    
    # Apply tolerance
    if tolerance > 0:
        # Convert to grayscale and threshold
        diff = diff.convert("L")
        threshold_val = tolerance
        diff = diff.point(lambda p: 255 if p > threshold_val else 0)
        bbox = diff.getbbox()
    else:
        bbox = diff.getbbox()
        
    if bbox:
        # Add some padding around the bounding box
        padding = 20
        w, h = im.size
        left = max(0, bbox[0] - padding)
        top = max(0, bbox[1] - padding)
        right = min(w, bbox[2] + padding)
        bottom = min(h, bbox[3] + padding)
        return im.crop((left, top, right, bottom))
    return im

images_to_crop = [
    "src/assets/brands/logo images/cervelo.jpg",
    "src/assets/brands/logo images/wilier.jpg",
    "src/assets/brands/logo images/polygon.jpg",
    "src/assets/brands/logo images/surly.jpg",
    "src/assets/brands/logo images/pinarello.jpg"
]

for img_path in images_to_crop:
    if os.path.exists(img_path):
        print(f"Processing {img_path}...")
        im = Image.open(img_path)
        cropped = trim(im, tolerance=15)
        # Save it back
        cropped.save(img_path, "JPEG", quality=95)
        print(f"Saved cropped image to {img_path}")
    else:
        print(f"File not found: {img_path}")
