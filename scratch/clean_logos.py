import os
from PIL import Image

def clean_cervelo():
    path = "src/assets/brands/logo images/cervelo.jpg"
    if os.path.exists(path):
        im = Image.open(path).convert("RGB")
        pixels = im.load()
        width, height = im.size
        # Replace near-white/light-gray background with pure white
        for x in range(width):
            for y in range(height):
                r, g, b = pixels[x, y]
                # If it's close to light gray/white, make it pure white
                if r > 235 and g > 235 and b > 235:
                    pixels[x, y] = (255, 255, 255)
        im.save(path, "JPEG", quality=95)
        print("Cleaned Cervelo background.")

def clean_polygon():
    path = "src/assets/brands/logo images/polygon.jpg"
    if os.path.exists(path):
        im = Image.open(path).convert("RGB")
        width, height = im.size
        # Crop the bottom part to remove the logoVector.com watermark
        # The watermark is at the bottom. Let's crop to 85% of height.
        cropped = im.crop((0, 0, width, int(height * 0.86)))
        
        # Now let's auto-trim the cropped image to remove extra white margins
        # Let's import ImageChops
        from PIL import ImageChops
        bg = Image.new("RGB", cropped.size, (255, 255, 255))
        diff = ImageChops.difference(cropped, bg)
        diff = diff.convert("L")
        # Apply small threshold
        diff = diff.point(lambda p: 255 if p > 15 else 0)
        bbox = diff.getbbox()
        if bbox:
            padding = 15
            left = max(0, bbox[0] - padding)
            top = max(0, bbox[1] - padding)
            right = min(cropped.size[0], bbox[2] + padding)
            bottom = min(cropped.size[1], bbox[3] + padding)
            cropped = cropped.crop((left, top, right, bottom))
            
        cropped.save(path, "JPEG", quality=95)
        print("Cleaned Polygon watermark.")

clean_cervelo()
clean_polygon()
