#!/usr/bin/env python3
"""Fabrique des fichiers .glypheo de test plus complets que ceux d'un projet vide.

Le format reproduit celui des fichiers Glypheo réels (NSKeyedArchiver, classes TCProject,
TCTrack, TCSlot, TCPanel, TCGroup, TCSurtitle, TCSurtitleText). Les passages stylés suivent
le format d'Apple pour NSAttributedString (NSAttributes en tableau + NSAttributeInfo).
Ce qui n'a jamais été vu dans un vrai fichier Glypheo (intermédiaires, transitions activées,
alignements) est une hypothèse : c'est justement ce que le rapport d'import signale.

Usage : python3 make_glypheo.py <dossier de sortie>
"""
import plistlib
import sys
from plistlib import UID


class Archive:
    def __init__(self):
        self.objects = ['$null']
        self.classes = {}

    def _slot(self):
        self.objects.append(None)
        return len(self.objects) - 1

    def cls(self, name, chain):
        if name not in self.classes:
            i = self._slot()
            self.objects[i] = {'$classname': name, '$classes': chain}
            self.classes[name] = UID(i)
        return self.classes[name]

    def value(self, v):
        i = self._slot()
        self.objects[i] = v
        return UID(i)

    def null(self):
        return UID(0)

    def obj(self, name, fields, chain=None):
        i = self._slot()
        d = dict(fields)
        d['$class'] = self.cls(name, chain or [name, 'NSObject'])
        self.objects[i] = d
        return UID(i)

    def string(self, s, mutable=False):
        if mutable:
            return self.obj('NSMutableString', {'NS.string': s}, ['NSMutableString', 'NSString', 'NSObject'])
        return self.value(s)

    def array(self, refs):
        return self.obj('NSMutableArray', {'NS.objects': list(refs)}, ['NSMutableArray', 'NSArray', 'NSObject'])

    def dict(self, pairs):
        keys = [self.value(k) for k, _ in pairs]
        return self.obj('NSDictionary', {'NS.keys': keys, 'NS.objects': [v for _, v in pairs]}, ['NSDictionary', 'NSObject'])

    def color_white(self, w, a=1.0):
        return self.obj('NSColor', {'NSColorSpace': 3, 'NSWhite': f'{w:g} {a:g}\0'.encode()}, ['NSColor', 'NSObject'])

    def color_rgb(self, r, g, b, a=1.0):
        return self.obj('NSColor', {'NSColorSpace': 1, 'NSRGB': f'{r:g} {g:g} {b:g} {a:g}\0'.encode()}, ['NSColor', 'NSObject'])

    def font(self, name, size):
        return self.obj('NSFont', {'NSName': self.value(name), 'NSSize': float(size), 'NSfFlags': 16}, ['NSFont', 'NSObject'])

    def para(self, align):
        return self.obj('NSMutableParagraphStyle', {'NSAlignment': align, 'NSAllowsTighteningForTruncation': 1},
                        ['NSMutableParagraphStyle', 'NSParagraphStyle', 'NSObject'])

    def attrs(self, font, size, color, align=2, extra=None):
        pairs = [('NSColor', color), ('NSParagraphStyle', self.para(align)), ('NSFont', self.font(font, size))]
        for k, v in (extra or {}).items():
            pairs.append((k, self.value(v)))
        return self.dict(pairs)

    def attributed(self, runs):
        """runs : [(texte, ref du dictionnaire d'attributs)]. Longueurs en unités UTF-16, comme NSString."""
        string = ''.join(t for t, _ in runs)
        fields = {'NSString': self.string(string, mutable=True)}
        if len(runs) == 1:
            fields['NSAttributes'] = runs[0][1]
        else:
            distinct = []
            info = bytearray()
            for t, a in runs:
                if a not in distinct:
                    distinct.append(a)
                for n in (len(t.encode('utf-16-le')) // 2, distinct.index(a)):
                    while n > 127:
                        info.append((n & 127) | 128)
                        n >>= 7
                    info.append(n)
            fields['NSAttributes'] = self.array(distinct)
            fields['NSAttributeInfo'] = self.value(bytes(info))
        return self.obj('NSMutableAttributedString', fields, ['NSMutableAttributedString', 'NSAttributedString', 'NSObject'])

    def write(self, root, path):
        data = {'$version': 100000, '$archiver': 'NSKeyedArchiver', '$top': {'root': root}, '$objects': self.objects}
        with open(path, 'wb') as f:
            plistlib.dump(data, f, fmt=plistlib.FMT_BINARY)


def rich(path):
    A = Archive()
    white = A.color_white(1)
    yellow = A.color_rgb(1, 0.88, 0)
    red = A.color_rgb(1, 0.2, 0.2)
    fr_id, en_id = 'AAAAAAAA-0000-4000-8000-000000000001', 'BBBBBBBB-0000-4000-8000-000000000002'
    fr_style = A.attrs('Helvetica', 13, white)
    en_style = A.attrs('Helvetica-Oblique', 11, yellow)
    fr = A.obj('TCTrack', {'name': A.value('Français'), 'identifier': A.value(fr_id), 'uid': 101, 'defaultStyle': fr_style})
    en = A.obj('TCTrack', {'name': A.value('English'), 'identifier': A.value(en_id), 'uid': 102, 'defaultStyle': en_style})

    def panel(title, w, h, zoom, tracks, v=0, hz=0, auto=True, space=80, bg=None):
        return A.obj('TCPanel', {
            'title': A.value(title), 'width': float(w), 'height': float(h), 'zoom': float(zoom),
            'trackSpace': float(space), 'autoSpace': auto, 'verticalAlignment': v, 'horizontalAlignment': hz,
            'backgroundColor': bg or A.color_rgb(0, 0, 0, 0), 'outputScreen': A.null(), 'tracks': A.array(tracks),
            'uid': 200 + len(A.objects),
        })

    p_cour = panel('Cour', 1024, 200, 200, [fr, en])
    p_jardin = panel('Jardin', 762, 200, 150, [fr])
    p_retour = panel('Retour régie', 1024, 301, 200, [en], v=2, hz=1, auto=False, space=30, bg=A.color_rgb(0, 0, 0.3))
    slots = [A.obj('TCSlot', {'uid': 300 + i, 'panel': p}) for i, p in enumerate([p_cour, A.null(), p_jardin, p_retour, A.null(), A.null()])]

    def text(track, runs, default=True):
        return A.obj('TCSurtitleText', {'attributedString': A.attributed(runs), 'hasDefaultStyle': default, 'track': track, 'uid': 400 + len(A.objects)})

    def surtitle(index, fr_runs, en_runs, enable=True, parent=-1, transition=False, ms=1000, fr_default=True, en_default=True):
        pairs = [(fr_id, text(fr, fr_runs, fr_default)), (en_id, text(en, en_runs, en_default))]
        return A.obj('TCSurtitle', {
            'index': index, 'parentIndex': parent, 'enable': enable, 'transitionEnabled': transition,
            'transitionDuration': ms, 'uid': 500 + len(A.objects), 'trackSurtitles': A.dict(pairs),
        })

    fr_b = A.attrs('Helvetica-Bold', 13, white)
    fr_i = A.attrs('Helvetica-Oblique', 13, white)
    fr_red = A.attrs('Helvetica', 13, red)
    fr_big = A.attrs('Helvetica', 19.5, white)
    fr_u = A.attrs('Helvetica', 13, white, extra={'NSUnderline': 1})
    fr_courier = A.attrs('Courier', 13, white)
    en_up = A.attrs('Helvetica', 11, yellow)

    g1 = A.obj('TCGroup', {'name': A.value('Acte 1'), 'uid': 601, 'surtitles': A.array([
        surtitle(0, [('Élise\u00a0: « Bonjour ! »', fr_style)], [('Élise: “Hello!”', en_style)]),
        surtitle(1, [('Il dit ', fr_style), ('non', fr_b), (' et ', fr_style), ('part', fr_i), (', ', fr_style), ('furieux', fr_red), ('.', fr_style)],
                 [('He says ', en_style), ('no', en_up), (' and leaves.', en_style)], fr_default=False, en_default=False),
        surtitle(2, [('Réplique coupée', fr_style)], [('Cut line', en_style)], enable=False),
        surtitle(0, [('Intermédiaire 🎭 ajouté', fr_style)], [('Added in between', en_style)], parent=2, transition=True, ms=1500),
        surtitle(3, [('Première ligne\nDeuxième ligne', fr_style)], [('First line\nSecond line', en_style)]),
    ])})
    g2 = A.obj('TCGroup', {'name': A.value('Acte 2'), 'uid': 602, 'surtitles': A.array([
        surtitle(4, [('Très important', fr_big)], [('Very important', en_style)], fr_default=False),
        surtitle(5, [('Souligné', fr_u), (' et ', fr_style), ('machine', fr_courier), ('\u2028retour', fr_style)], [('Underlined', en_style)], fr_default=False),
    ])})
    root = A.obj('TCProject', {'tracks': A.array([fr, en]), 'slots': A.array(slots), 'groups': A.array([g1, g2]), 'uid': 9007199254740993})
    A.write(root, path)


def ecran(path):
    """Comme un vrai fichier de compagnie : surtitres au style propre (taille 16) alors que les pistes disent 55 ou 43,
    panneau assigné à un projecteur (TCOutputScreen), interlettrage à 0, couleur de contour sans épaisseur,
    remplacement de police par macOS, jaunes presque identiques, piste vide, espaces en bout de ligne, ligature."""
    A = Archive()
    white = A.color_white(1)
    green = A.color_rgb(0, 1, 0)
    los_id, de_id, fr_id, t5_id = ('C0000000-0000-4000-8000-00000000000%d' % i for i in range(1, 5))
    los = A.obj('TCTrack', {'name': A.value('LANGUAGE ON STAGE'), 'identifier': A.value(los_id), 'uid': 1, 'defaultStyle': A.attrs('Helvetica', 20, green)})
    de = A.obj('TCTrack', {'name': A.value('DEUTSCH'), 'identifier': A.value(de_id), 'uid': 2, 'defaultStyle': A.attrs('Helvetica', 55, white)})
    fr = A.obj('TCTrack', {'name': A.value('FRANCAIS'), 'identifier': A.value(fr_id), 'uid': 3, 'defaultStyle': A.attrs('Helvetica', 43, white)})
    t5 = A.obj('TCTrack', {'name': A.value('Track 5'), 'identifier': A.value(t5_id), 'uid': 4, 'defaultStyle': A.attrs('Helvetica', 13, white)})
    screen = A.obj('TCOutputScreen', {'displayOriginalFrame': A.value('{{-1920, -127}, {1920, 1080}}'), 'displayName': A.value('BenQ PJ (1920x1080)'), 'displayID': 2})

    def panel(title, w, h, zoom, tracks, v, hz, scr, bg, auto=False, space=22):
        return A.obj('TCPanel', {
            'title': A.value(title), 'width': float(w), 'height': float(h), 'zoom': float(zoom), 'trackSpace': float(space),
            'autoSpace': auto, 'verticalAlignment': v, 'horizontalAlignment': hz, 'backgroundColor': bg,
            'outputScreen': scr, 'tracks': A.array(tracks), 'uid': 200 + len(A.objects),
        })
    p_main = panel('"scène"', 1850, 498, 600, [de], 2, 1, screen, A.color_rgb(0, 0.89, 0.35, 0))
    p_side = panel('Jardin', 960, 300, 300, [fr], 0, 0, A.null(), A.color_rgb(0, 0, 0.5, 1))
    slots = [A.obj('TCSlot', {'uid': 300 + i, 'panel': pn}) for i, pn in enumerate([p_main, p_side, A.null(), A.null(), A.null(), A.null()])]

    def own(font, color, extra=None):
        return A.attrs(font, 16, color, extra=extra)
    w16 = own('Helvetica', white)
    g16 = own('Helvetica', green)
    kern0 = A.attrs('Helvetica', 16, white, extra={'NSKern': 0})
    stroke_c = A.dict([('NSColor', white), ('NSParagraphStyle', A.para(2)), ('NSFont', A.font('Helvetica', 16)), ('NSStrokeColor', A.color_rgb(1, 0, 0))])
    orig = A.dict([('NSColor', white), ('NSParagraphStyle', A.para(2)), ('NSFont', A.font('Helvetica', 16)), ('NSOriginalFont', A.font('Helvetica', 16))])
    yellows = [own('Helvetica', A.color_rgb(*c)) for c in [(1, 0.925, 0), (0.925, 1, 0), (1, 0.973, 0), (1, 0.855, 0)]]

    def text(track, runs, default=False):
        return A.obj('TCSurtitleText', {'attributedString': A.attributed(runs), 'hasDefaultStyle': default, 'track': track, 'uid': 400 + len(A.objects)})

    def surt(index, los_runs, de_runs, fr_runs, default=False):
        pairs = [(los_id, text(los, los_runs, default)), (de_id, text(de, de_runs, default)), (fr_id, text(fr, fr_runs, default)), (t5_id, text(t5, [(' ', w16)], default))]
        return A.obj('TCSurtitle', {'index': index, 'parentIndex': -1, 'enable': True, 'transitionEnabled': False, 'transitionDuration': 1000,
                                    'uid': 500 + len(A.objects), 'trackSurtitles': A.dict(pairs)})
    los_def = A.attrs('Helvetica', 20, green)
    de_def = A.attrs('Helvetica', 55, white)
    fr_def = A.attrs('Helvetica', 43, white)
    surtitles = [
        surt(0, [('SHUTTER !', yellows[0])], [(' ', w16)], [(' ', w16)]),
        surt(1, [('Regarder ', g16), ('lumière', yellows[1]), (' puis ', g16), ('GO', yellows[2])],
             [('Ein Schwarm Schwalben glitt ', w16), ('über', kern0), (' den Himmel. ', w16)],
             [(' Un vol d’hirondelles ', w16), ('glissait', stroke_c), ('\nsur le ciel bleu. ', w16)]),
        surt(2, [('Chantal', yellows[3])], [('Chantal hockte\nauf ihrem Bett,', orig)], [('quasi souﬀocata, de catalogues.', w16)]),
        surt(3, [(' ', los_def)], [(' ', de_def)], [(' ', fr_def)], default=True),
        surt(4, [('Note', own('Helvetica', A.color_rgb(0, 1, 0.118)))], [('Am Boden, neben dem Bett,', w16)], [('Sur le sol, à côté du lit,', w16)]),
    ]
    g = A.obj('TCGroup', {'name': A.value('Chrüsimüsi'), 'uid': 600, 'surtitles': A.array(surtitles)})
    root = A.obj('TCProject', {'tracks': A.array([los, de, fr, t5]), 'slots': A.array(slots), 'groups': A.array([g]), 'uid': 1})
    A.write(root, path)


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    rich(f'{out}/glypheo-riche.glypheo')
    ecran(f'{out}/glypheo-ecran.glypheo')
    print('ok')
