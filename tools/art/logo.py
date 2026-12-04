#!/usr/bin/env python3
"""Gera o logo do WorkForces: uma caneca de café 16-bit com "WF", em 48×48 pixels.

Uso, na raiz do repositório (precisa de Python 3.10+ e Pillow):
    python tools/art/logo.py

Grava packages/client/public/brand/logo.svg (viewBox 0 0 48 48, um <rect> por trecho de pixels) e
packages/app/release/icon.png (256×256: o logo ampliado 5×, 240 px, centralizado, sem suavizar) e
packages/client/public/brand/logo-48.png (o ícone da janela, em 48×48).
Use o SVG só em múltiplos de 48 px, para o pixel ficar nítido.
"""
import os
import math
from PIL import Image
N=48
im=Image.new("RGBA",(N,N),(0,0,0,0)); px=im.load()
def hx(h,a=255): return (int(h[1:3],16),int(h[3:5],16),int(h[5:7],16),a)
def put(x,y,c):
    if not(0<=x<N and 0<=y<N): return
    if c[3]<255 and px[x,y][3]>0:
        a=c[3]/255; b=px[x,y]; px[x,y]=(round(c[0]*a+b[0]*(1-a)),round(c[1]*a+b[1]*(1-a)),round(c[2]*a+b[2]*(1-a)),255)
    else: px[x,y]=c
# ---------- fundo ----------
RAD=10
def inbox(x,y,r=RAD,m=0):
    x0,y0,x1,y1=m,m,N-1-m,N-1-m
    cx=min(max(x,x0+r),x1-r); cy=min(max(y,y0+r),y1-r)
    return (x-cx)**2+(y-cy)**2 <= r*r+0.4*r
bg=["#74b6ff","#68aeff","#5ea6fe","#559efc","#4c96f9","#448ef5","#3c86f0","#357dea","#2f75e3","#2a6ddb"]
for y in range(N):
    for x in range(N):
        if inbox(x,y): put(x,y,hx(bg[min(9,y*10//N)]))
for y in range(N):
    for x in range(N):
        if inbox(x,y) and not inbox(x,y,RAD-1,1): put(x,y,hx("#2156b8"))
for x in range(9,39): put(x,2,hx("#a9d2ff",150))
# ---------- geometria ----------
CX=21.5; RX=14.0; TOP=15.5; BOT=39.0; RY=4.0
HX,HY,HRX,HRY=35.5,27.5,7.0,8.0   # alça (elipse)
HIN=0.52                          # furo relativo
def e(x,y,cx,cy,rx,ry): return ((x-cx)/rx)**2+((y-cy)/ry)**2
lab={}
for y in range(N):
    for x in range(N):
        xc,yc=x+0.5,y+0.5
        t=(xc-CX)/RX
        inside_x=abs(t)<=1
        fb= BOT+RY*math.sqrt(max(0,1-t*t)) if inside_x else -1
        if e(xc,yc,CX,TOP,RX,RY)<=1:
            lab[(x,y)]="coffee" if e(xc,yc,CX,TOP+0.3,RX-1.8,RY-1.2)<=1 else "rim"
        elif inside_x and TOP<=yc<=fb:
            lab[(x,y)]="body"
        elif xc>CX+RX-2 and e(xc,yc,HX,HY,HRX,HRY)<=1 and e(xc,yc,HX,HY,HRX*HIN,HRY*HIN)>1:
            lab[(x,y)]="handle"
# poda pixels soltos da alça
for _ in range(2):
    for (x,y) in [k for k,v in lab.items() if v=="handle"]:
        n=sum(1 for dx,dy in ((1,0),(-1,0),(0,1),(0,-1)) if (x+dx,y+dy) in lab)
        if n<=1: del lab[(x,y)]
# sombra no chão
for y in range(N):
    for x in range(N):
        d=e(x+0.5,y+0.5,23,43.2,18,2.6)
        if d<=1 and (x,y) not in lab: put(x,y,hx("#1b4aa3",120 if d<.5 else 70))
tones=["#ffffff","#fbf8f1","#f4efe3","#ebe4d4","#e0d6c1","#d2c5aa","#c1b294","#ad9e80"]
def tone(xc):
    t=max(-1,min(1,(xc-CX)/RX)); th=math.asin(t)
    inten=max(0,min(1,0.5+0.5*math.cos(th+0.7)))
    return round((1-inten)*(len(tones)-1))
W=["111.....111","111.....111","111.....111","111.111.111","111.111.111","11111111111",".1111.1111.",".111...111.","..1.....1.."]
F=["1111111","1111111","111....","111....","111111.","111111.","111....","111....","111...."]
letters=set()
LX,LY=10,23
for dy,row in enumerate(W):
    for dx,ch in enumerate(row):
        if ch=="1": letters.add((LX+dx,LY+dy))
for dy,row in enumerate(F):
    for dx,ch in enumerate(row):
        if ch=="1": letters.add((LX+13+dx,LY+dy))
blue=["#3a88fb","#2e7bf0","#276ee0","#2163cf","#1c58bd","#184daa","#154397","#123a84"]
for (x,y),k in lab.items():
    xc,yc=x+0.5,y+0.5
    if k=="body":
        i=tone(xc)
        t=(xc-CX)/RX; fb=BOT+RY*math.sqrt(max(0,1-t*t))
        if yc>fb-2.0: i=min(7,i+1)
        if (x,y) in letters:
            put(x,y,hx("#6aacff" if y==LY else blue[i]))
        else:
            put(x,y,hx(tones[i]))
    elif k=="rim":
        put(x,y,hx("#fffdf8" if yc<TOP+1.2 else "#efe8d9"))
    elif k=="coffee":
        f=(yc-(TOP-RY))/(2*RY)
        put(x,y,hx("#43250f" if f<.45 else "#57321a" if f<.7 else "#6b4122"))
    elif k=="handle":
        dy=yc-HY
        i=1 if dy<-3 else 3 if dy<2 else 5
        put(x,y,hx(tones[i]))
# brilho vertical no corpo
for y in range(19,37):
    for x,a in ((12,210),(13,110)):
        if lab.get((x,y))=="body" and (x,y) not in letters: put(x,y,(255,255,255,a))
# reflexo no café
for (x,y) in [(14,14),(15,14),(16,14),(15,15)]:
    if lab.get((x,y))=="coffee": put(x,y,hx("#9b6a40"))
# contorno pela silhueta (caneca + alça)
OUT=hx("#1f2b4a")
mask=set(lab)
for (x,y) in mask:
    if any((x+dx,y+dy) not in mask for dx,dy in ((1,0),(-1,0),(0,1),(0,-1))):
        put(x,y,OUT)
# borda interna do café (sombra), sem contorno duro
for (x,y),k in lab.items():
    if k=="coffee" and any(lab.get((x+dx,y+dy))=="rim" for dx,dy in ((0,-1),(1,0),(-1,0))):
        put(x,y,hx("#2f190a"))
# separação suave entre a borda da frente e o corpo
for (x,y),k in lab.items():
    if k=="body" and lab.get((x,y-1))=="rim":
        put(x,y,hx("#d8ccb3"))
# vapor
for x0,ph in [(16,0.0),(22,1.7),(28,3.2)]:
    for i in range(9):
        y=11-i
        x=round(x0+1.5*math.sin(i*0.8+ph))
        a=int(220*(1-i/10))
        put(x,y,(255,255,255,a))
        if i<5: put(x+1,y,(255,255,255,a//2))
def svg():
    rects=[]
    for y in range(N):
        x=0
        while x<N:
            c=px[x,y]
            if c[3]==0: x+=1; continue
            x2=x
            while x2<N and px[x2,y]==c: x2+=1
            op='' if c[3]==255 else f' fill-opacity="{c[3]/255:.2f}"'
            rects.append(f'<rect x="{x}" y="{y}" width="{x2-x}" height="1" fill="#{c[0]:02x}{c[1]:02x}{c[2]:02x}"{op}/>')
            x=x2
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" shape-rendering="crispEdges">'
            '<title>WorkForces</title>' + "".join(rects) + '</svg>\n')

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

def main():
    target = os.path.join(ROOT, "packages", "client", "public", "brand", "logo.svg")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "w", encoding="utf-8", newline="\n") as f:
        f.write(svg())
    icon = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    icon.paste(im.resize((240, 240), Image.Resampling.NEAREST), (8, 8))
    icon.save(os.path.join(ROOT, "packages", "app", "release", "icon.png"), optimize=True)
    # O ícone da janela: o nativeImage do Electron não lê SVG.
    im.save(os.path.join(os.path.dirname(target), "logo-48.png"), optimize=True)
    print("logo gravado em packages/client/public/brand/logo.svg e logo-48.png, e em packages/app/release/icon.png")

if __name__ == "__main__":
    main()
