"""As plantas e os enfeites em cima da mesa (#156): desenho próprio, menos o bonequinho. A bromélia e as flores usam as cores do LPC (Planter.png)."""
from PIL import Image

LEAVES = {"D": "#19332d", "G": "#25562e", "L": "#468232", "Y": "#75a743"}
BROMELIAD = LEAVES | {
    "R": "#7b2008", "r": "#b54936", "o": "#cf6f30", "h": "#e09c4c",  # a flor
    "k": "#4a2320", "s": "#8a4630", "c": "#b8663f", "l": "#d98d5c",  # o vaso de barro
}
FLOWERS = LEAVES | {
    "P": "#5e2043", "M": "#ef747e", "W": "#ffad97", "y": "#f3c35f", "u": "#f4e48d",  # as flores
    "k": "#4b4b60", "s": "#958080", "c": "#c4b59f", "l": "#e3e7d3", "b": "#3aafc2", "a": "#73bed3",  # o vaso de louça
}

# Um pixel por letra; "." é transparente.
ART = {
    "pot-bromeliad": (BROMELIAD, """
        ........h........
        .......hor.......
        .......orR.......
        ......horrR......
        .......orR.......
        ......horrR......
        .......rRR.......
        ..YL....R....LL..
        .YGGL..YRG..LGGL.
        YG.DGL.LRG.LGD.GL
        G...DGLLRGLGD...G
        ..YLL.GYGLG.LLL..
        .YLGGLGYGLGLGGGL.
        LG..DGGLGLGGD..DG
        G..kkDGDGDGDkk..D
        ...kllDcGccDsk...
        ...kkkkkkkkkkk...
        ....klccccssk....
        ....klccccssk....
        .....klcccsk.....
        .....klccssk.....
        ......kkkkk......
    """),
    "pot-flowers": (FLOWERS, """
        .....LGG.......
        ...GPMPGLPMP...
        ..LGMWMGGMWMG..
        .GyGPMPLGPMPLG.
        .LGGGLyGGGLGGG.
        GPMPGGGPMPGyGLD
        LMWMGyGMWMGLPMP
        GPMPLGGPMPGGMWM
        .DGGGLGGLGyGPMP
        ..DDGDGDGGDGDD.
        ...kkkkkkkkk...
        ...kllcccssk...
        ....kkkkkkk....
        ...klabcabsk...
        ...klbacbask...
        ....klccssk....
        .....kkkkk.....
    """),
    "pot-cactus": ({"k": "#1c3d2a", "g": "#4c9a4a", "l": "#7cc45f", "d": "#2f6e3a", "p": "#f06fa4", "P": "#ffb3d0", "t": "#c9693f", "T": "#e29060", "u": "#8f4429", "n": "#4a2320"}, """
        .....pPp.....
        .....kpk.....
        ....klggk....
        ....klgdk.kk.
        .kk.klgdkklgk
        klgkklgdkkgdk
        kgdkklgdkgdk.
        .kgdglgdddk..
        ..kkklgdkk...
        ....klgdk....
        ..nnnnnnnnn..
        ..nTTttttun..
        ...nTttttn...
        ...nTtttun...
        ....nnnnn....
    """),
    "pot-sunflower": ({"y": "#f7c93c", "Y": "#fde37a", "o": "#e39a2a", "b": "#6b3a1e", "B": "#8a5230", "G": "#2f6e3a", "g": "#4c9a4a", "l": "#7cc45f", "K": "#2b3c5c", "t": "#4f86c6", "T": "#86b4e4", "u": "#35629a"}, """
        .....yYy.....
        ..yy.yYy.yy..
        ..yYyoyoyYy..
        ...yobbboy...
        .yyybBbbbyyy.
        .YYobbBbboYY.
        .yyybbbBbyyy.
        ...yobbboy...
        ..yYyoyoyYy..
        ..yy.yYy.yy..
        .....yGy.....
        ..ll..G.ll...
        ..lgg.Ggglg..
        ...ggGGgg....
        ..KKKKKKKKK..
        ..KTTttttuK..
        ...KTttuuK...
        ...KTtttuK...
        ....KKKKK....
    """),
    "pot-bonsai": ({"d": "#1f4a2c", "g": "#3f8038", "l": "#6fb04e", "L": "#97cf69", "b": "#5b3420", "B": "#8a5230", "k": "#2b2233", "t": "#a8443c", "T": "#cc6a5c", "u": "#7c2e2c", "m": "#4c9a4a"}, """
        ......ddddd.....
        ....ddlLLlgdd...
        ...dlLLllgggdd..
        ..ddglllgggggd..
        .dlldddggggddd..
        dlLlggddddddlld.
        dgllggd.bBdlLlgd
        .dddddb.bBdgggdd
        ......bbBb.ddd..
        .......bBb......
        ......bBBb......
        .kkkkkmmmmkkkkk.
        .kTTTttttttttuk.
        ..kTttttttttuk..
        ..kkkkkkkkkkkk..
    """),
    "toy-duck": ({"k": "#7a4a12", "y": "#f7c93c", "l": "#fdea8a", "d": "#d99a22", "o": "#e8702a", "e": "#1b192b"}, """
        .....kkkk....
        ....klyyyk...
        ....kyyyeyk..
        ....kyyyyoooo
        ....kyyyyooo.
        .k...kyyyyk..
        kykkkyyyyyyk.
        klyyyyyyyyyyk
        kyyydddyyyyyk
        .kyyyddddyydk
        ..kddddddddk.
        ...kkkkkkkk..
    """),
    # O bonequinho não é desenho do projeto: vem de um GIF de terceiros, de autoria não identificada, recortado do fundo e
    # reduzido. Sai a pedido de quem o fez.
    "toy-figure": ({"k": "#100a08", "a": "#1b1210", "b": "#572812", "c": "#8c3b19", "d": "#924421", "e": "#a25a2b", "f": "#a8582c", "g": "#b2612f", "h": "#bf6c38", "i": "#c5752e", "j": "#c97f41", "l": "#d99e47", "m": "#ecc65f", "n": "#fbf2d0", "o": "#fbf6d1"}, """
        ......aaa..
        .....ammma.
        ....almmlia
        ....agegjia
        ....aknnkna
        ....amlmola
        ....adcebba
        .....abddca
        .....addeha
        .....aeghha
        .....aehgfa
        .....adggja
        .....adfjma
        .....adfjla
        ....agbaca.
        ...aladafa.
        ...agaaaga.
        ..aha.acca.
        .ajea.adda.
        .aga.afdda.
        afdaaggaga.
        aca.afahgga
        .a...a.aaa.
    """),
    "toy-dinosaur": ({"k": "#1f4a2c", "g": "#5cab4a", "l": "#8fd06a", "d": "#3f8038", "y": "#f3c35f", "e": "#1b192b", "w": "#f4f0df"}, """
        ......kkkkk..
        .....kgllggk.
        ....ykggeggk.
        ....kgggggggk
        ...ykggwwwwk.
        ....kggkkkk..
        k..ykglyyk...
        gk.kgglyygk..
        dgkkggyyyk...
        kdggggyyyk...
        .kddggggk....
        ..kkdkkdk....
        ...kkk.kk....
    """),
    "toy-robot": ({"k": "#232a3a", "g": "#8fa3b8", "l": "#c3d1de", "d": "#64768c", "r": "#e0524a", "c": "#59d3e6", "y": "#f3c35f"}, """
        .....r......
        .....k......
        ..kkkkkkkk..
        ..klllgggk..
        .kkkccgcckk.
        ..kgggggdk..
        ..kkkkkkkk..
        .gkllgggdkg.
        .gkgryrgdkg.
        .dkggggddkd.
        ..kkkkkkkk..
        ...kdk.kdk..
        ..kggk.kggk.
    """),
    "toy-kitten": ({"k": "#4a2a18", "o": "#e8944a", "d": "#bf6b2c", "w": "#f8ead6", "p": "#ef9a9a"}, """
        .k..k..........
        kokkok.kkkkk...
        koooookodoodk..
        kokookodoodook.
        kowwookoooooodk
        .kpwokooooooook
        .kwwwwwoooddddk
        ..kkkkkkkkkkkk.
    """),
    "toy-fishbowl": ({"k": "#33506b", "w": "#d8f1f8", "b": "#6cc4e6", "B": "#3f98c9", "o": "#f08030", "g": "#4fae4f", "s": "#e2c48a", "e": "#1b192b"}, """
        ...kkkkkkk...
        ...kwwwwwk...
        ..kbbbbbbbk..
        .kwbbbbbbbbk.
        kwbbbbboobogk
        kwbgbboeooogk
        kbbgbbooobogk
        kbgbbbbbbbgBk
        kbgbbbbbbbgBk
        .ksssssssssk.
        ..kssssssskk.
        ...kkkkkkk...
    """),
    "toy-rocket": ({"k": "#2b2b3f", "w": "#eef0ee", "g": "#c3c9cf", "r": "#dc4a42", "R": "#a6323a", "c": "#59b7e6", "s": "#8b8f9b"}, """
        .....k.....
        ....krk....
        ...krrRk...
        ..kwwwggk..
        ..kwwwggk..
        ..kwccggk..
        ..kwccggk..
        ..kwwwggk..
        ..kwwwggk..
        .krwwwggRk.
        krrwwwggRRk
        krkkkkkkkRk
        kk..ksk..kk
        ...ksssk...
        ...kkkkk...
    """),
    "toy-cube": ({"k": "#1b192b", "r": "#dc4a42", "g": "#4fae4f", "b": "#3f7bd1", "y": "#f4d04a", "o": "#ee8a35", "w": "#f2f1ea"}, """
        ...kkkkkkkk.
        ..kyykwwkrrk
        .kwwkookyykk
        kkkkkkkkkkbk
        krrkggkbbkbk
        krrkggkbbkkk
        kkkkkkkkkkwk
        kookrrkyykwk
        kookrrkyykkk
        kkkkkkkkkkgk
        kbbkwwkrrkgk
        kbbkwwkrrkk.
        kkkkkkkkkk..
    """),
    "toy-mug": ({"k": "#33323f", "w": "#f2f1ea", "g": "#c9c7bf", "c": "#5a3420", "C": "#7d4c30", "r": "#3f86c9", "R": "#2f689f", "v": "#e8eef1"}, """
        ...v...v....
        ....v...v...
        ...v...v....
        ............
        .kkkkkkkk...
        kcCcccccck..
        kwkkkkkkgkkk
        kwwwwwwggk.k
        kwwwwwwggk.k
        krrrrrrRRk.k
        krrrrrrRRkkk
        kwwwwwwggk..
        .kwwwwggk...
        ..kkkkkk....
    """),
    "toy-picture": ({"k": "#3a2418", "o": "#b9793f", "O": "#d99a58", "s": "#8ecae6", "m": "#6d7fa3", "M": "#56668a", "w": "#f4f6f5", "g": "#5cab4a", "G": "#3f8038", "y": "#f7d35c"}, """
        kkkkkkkkkkkkk
        kOOOOOOOOOOok
        kOsssssssssok
        kOyyssswsssok
        kOyyssmwmssok
        kOssssmmMmsok
        kOswsmmmMMmok
        kOmmmmmMMMMok
        kOggggggGGGok
        kOgggGGGGGGok
        kOooooooooook
        kkkkkkkkkkkkk
        ..kk.....kk..
    """),
    "toy-lamp": ({"k": "#2b2b3f", "r": "#dc4a42", "R": "#a6323a", "l": "#f08a7e", "y": "#fff1a8", "g": "#8b8f9b"}, """
        ......kkk.....
        .....krrRk....
        ....klrrRRk...
        ...klrrrRRk...
        ..klrrrRRkgk..
        ..kkkkkkk.kgk.
        ...yyyyy...kgk
        ..yyyyyyy..kgk
        ..........kgk.
        .........kgk..
        ........kgk...
        .......kgk....
        .....kkkgkk...
        ....krrrrRRk..
        ....kkkkkkkk..
    """),
    "toy-books": ({"k": "#2b2233", "r": "#c8453f", "R": "#e46f63", "b": "#3a68b0", "B": "#5f90d6", "g": "#3f8a4c", "G": "#6bb86c", "w": "#f1ead4", "y": "#f3c35f"}, """
        ...kkkkkkkkk..
        ..kGGGGGGGGwk.
        ..kgyggggggwk.
        .kkkkkkkkkkk..
        kRRRRRRRRRRwk.
        krrryyrrrrrwk.
        kkkkkkkkkkkkk.
        .kBBBBBBBBBBwk
        .kbybbbbbbbbwk
        .kkkkkkkkkkkkk
    """),
}


def with_shadow(image):
    """Uma sombra curta no tampo, à direita das duas linhas de baixo."""
    rows = {y: max(x for x in range(image.width) if image.getpixel((x, y))[3]) for y in (image.height - 2, image.height - 1)}
    shaded = Image.new("RGBA", (max(image.width, max(rows.values()) + 3), image.height))
    shaded.paste(image)
    for y, right in rows.items():
        for x in (right + 1, right + 2):
            shaded.putpixel((x, y), (0, 0, 0, 80))
    return shaded


def build_desk_things():
    """As plantas (pot-*) e os enfeites (toy-*). Nenhum bloqueia nada: ficam em cima da mesa, que já bloqueia."""
    props = {}
    for name, (colors, art) in ART.items():
        rows = art.split()
        image = Image.new("RGBA", (len(rows[0]), len(rows)))
        for y, row in enumerate(rows):
            for x, letter in enumerate(row):
                if letter != ".":
                    image.putpixel((x, y), tuple(bytes.fromhex(colors[letter][1:])) + (255,))
        props[name] = (with_shadow(image), None)
    return props
