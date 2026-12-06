"""Prepare Zero Client's static scene assets and original app mark (Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
root=Path(__file__).resolve().parents[1]
out=root/'public'/'zero'; out.mkdir(exist_ok=True)
import argparse
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--scene', type=Path, help='Optional replacement source artwork; existing backdrop stays untouched otherwise.')
args=parser.parse_args()
if args.scene:
 im=Image.open(args.scene).convert('RGB')
 im.thumbnail((1440,810),Image.Resampling.LANCZOS)
 im.save(out/'aurora-outpost.webp',quality=83,method=6)
 im.resize((640,360),Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(7)).save(out/'mods-glass.webp',quality=74,method=6)

mark=Image.new('RGBA',(512,512)); p=ImageDraw.Draw(mark)
p.rounded_rectangle((15,15,497,497),radius=111,fill='#071726',outline='#375a72',width=11)
for inset in range(26,162):
 c=(8+(inset-26)//11,28+(inset-26)//4,44+(inset-26)//5)
 p.rounded_rectangle((inset,inset,512-inset,512-inset),radius=max(12,110-inset//2),fill=c)
p.polygon([(91,149),(383,116),(429,162),(429,366),(124,420),(91,382)],fill='#102736')
p.polygon([(106,144),(380,116),(410,143),(410,321),(193,362),(131,379),(108,349),(303,197),(125,213)],fill='#258e98')
p.polygon([(106,144),(380,116),(410,143),(229,300),(397,273),(407,319),(131,370),(104,340),(303,183),(120,209)],fill='#73f3cd')
p.polygon([(106,144),(380,116),(410,143),(133,178),(120,209)],fill='#c0ffef')
p.ellipse((410,77,431,98),fill='#ffd392');p.ellipse((71,400,83,412),fill='#ffd392')
mark.save(out/'mark.png')
icons=root/'src-tauri'/'icons'
for name,s in [('icon.png',512),('32x32.png',32),('64x64.png',64),('128x128.png',128),('128x128@2x.png',256)]:
 mark.resize((s,s),Image.Resampling.LANCZOS).save(icons/name)
mark.save(icons/'icon.ico',sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
mark.save(icons/'icon.icns')
for f in icons.glob('Square*.png'):
 mark.resize(Image.open(f).size,Image.Resampling.LANCZOS).save(f)
f=icons/'StoreLogo.png';mark.resize(Image.open(f).size,Image.Resampling.LANCZOS).save(f)
