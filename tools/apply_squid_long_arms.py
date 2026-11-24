"""Install the regenerated long-tentacle squid sprite (checkerboard already matted)."""
import os
from PIL import Image

SRC = "/tmp/diaoyu-check/squid_matted.png"
TARGET_W = 640
img = Image.open(SRC).convert("RGBA")
h = round(img.height * TARGET_W / img.width)
img = img.resize((TARGET_W, h), Image.LANCZOS)
# trim fully-transparent margins but keep a small pad
bbox = img.getchannel("A").getbbox()
pad = 6
bbox = (max(0,bbox[0]-pad), max(0,bbox[1]-pad), min(img.width,bbox[2]+pad), min(img.height,bbox[3]+pad))
img = img.crop(bbox)
dirs = ["public/res/textures/creatures", "dist/res/textures/creatures", "dist-wechat/res/textures/creatures"]
for d in dirs:
    if os.path.isdir(d):
        img.save(os.path.join(d, "squid.png"))
        print("saved", os.path.join(d, "squid.png"), img.size)
