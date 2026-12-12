"""Original PCM substitutes for every internal and Plus+1 slot. No device data is read."""
import math
import numpy as np
from pack import zone

NAMES=(
    'Hammer piano|Tine keys|Bright reeds|Clavinet|Plucked keys|Tonewheel|Chapel organ|Celestial organ|'
    'Nylon string|Steel string|Electric guitar|Wire lute|Bright lute|Upright bass|Picked bass|Electric bass|'
    'Finger bass|Round synth bass|Bright synth bass|Vibraphone|Glass bell|Tubular bell|Ring bell|Thumb piano|'
    'Fixed thumb piano|Digital mallet|Concert flute|Pan pipes|Air flute|Vocal ensemble|Vowel choir|Bowed ensemble|'
    'Horn section|Bright horns|Reed sax|Muted horn|Solo trumpet|Low brass|Double reed|Zither tremolo|Bamboo tremolo|'
    'Rhythm pulse|Atmosphere|Fixed atmosphere|Bent metal|Wind chime|Resonant pole|Fixed pole|Wood block|Fixed block|'
    'Finger snap|Soft pop|Water drop|Fixed drop|Breath|Fixed breath|Pluck|Fixed pluck|Mallet strike|Fixed strike|'
    'Hammer tap|Metal strike|Fixed metal|Pick noise|Driven guitar|Fixed drive|Slapped bass|Fixed slap A|Fixed slap B|'
    'Struck wire|Air pipe wave|Ping wave|High vowel|Low vowel|Vocal wave|Fixed high vowel|Fixed low vowel|'
    'Harmonic EP A|Harmonic EP B|Harmonic EP C|Harmonic piano|Harmonic clav|Harmonic vibes|Harmonic bass A|'
    'Harmonic bass B|Harmonic bell|Harmonic organ A|Harmonic organ B|Harmonic voice|Square|Stepped spectrum A|'
    'Saw|Stepped spectrum B|Quarter pulse|Narrow pulse|Stepped spectrum C|Stepped spectrum D|Stepped spectrum E|'
    'Triangle|Sine|Warm electric piano|Sharp electric piano|Soft organ|Bright organ|Acoustic guitar|Rock guitar|'
    'Guitar wave|Clean electric|Concert harp|Wire harp|Round electric bass|Marimba|Glockenspiel|Glock wave|Solo flute|'
    'Solo violin|Dance bell|Fixed dance bell|Metallic wave|Fixed metallic wave|Noise|Fixed noise|Saw pad|Digital synth|'
    'Fixed bass drum|Fixed low kick|Fixed high kick|Conga|Frame drum|Rainstick|Fixed rainstick|Claves|Goblet drum A|'
    'Goblet drum B|Seed shaker|Deep skin drum|Tabla low|Tabla open|Tabla mute|Fixed vocal hit A|Fixed vocal hit B|'
    'Fixed vocal hit C|Frame drum bright|Sync A|Sync B|Sync C').split('|')
GROUPS={
    'ep':{1,2,77,78,79,80,100,101},'organ':{5,6,7,86,87,102,103},
    'guitar':{3,4,8,9,10,11,12,39,56,57,63,64,65,69,81,104,105,106,107,108,109},
    'bass':{13,14,15,16,17,18,66,67,68,83,84,110},
    'bell':{19,20,21,22,23,24,25,44,45,46,47,52,53,58,59,61,62,71,82,85,111,112,113,116,117,118,119},
    'flute':{26,27,28,40,70,114},'voice':{29,30,72,73,74,75,76,88,139,140,141},
    'string':{31,115,122},'brass':{32,33,35,36,37},'reed':{34,38},
    'noise':{50,51,54,55,120,121,129,130,134},'hit':{48,49,60,124,125,126,127,128,131,132,133,135,136,137,138,142},
}
FIXED={24,43,47,49,53,55,57,59,62,65,67,68,75,76,117,119,121,124,125,126,130,139,140,141}
ONE_SHOT={'ep','guitar','bass','bell','noise','hit'}
# VERIFIED: with harmonics up to 0.46 x the sample rate and zones reaching 9 to 37 semitones above their root, 203 of 208
# looped zones aliased above -50 dB (median -32 dB) at their top key plus 7 semitones of pitch modulation
# (scripts/alias-check.mjs). Every harmonic now stays under SAFE_HZ at its zone's top key plus HEADROOM semitones, and the
# last octave below that limit fades out, so no harmonic folds back above 24 kHz. Looped waves are small, so they get a
# root every 6 semitones; one-shots, which are long, keep five roots and lose more of their top octave instead.
SAFE_HZ,HEADROOM=20000.,7
LOOP_ROOTS=list(range(24,121,6))
SHOT_ROOTS=[36,54,72,90,108]

def limit(span,rate):
    """The highest harmonic frequency at the root for a zone reaching `span` semitones above it."""
    return min(.46*rate,SAFE_HZ/2**((span+HEADROOM)/12))

def taper(hz,top):
    """1 up to half the limit, then a cos² fade to 0 at the limit."""
    return 1. if hz<=top/2 else 0. if hz>=top else math.cos(math.pi/2*(hz-top/2)/(top/2))**2

def zones_of(roots):
    """(root, lowest key, highest key) for adjacent zones that cover all 128 keys."""
    step=roots[1]-roots[0] if len(roots)>1 else 128
    return [(n,0 if j==0 else n-step//2,127 if j+1==len(roots) else n+step-step//2-1) for j,n in enumerate(roots)]

def generate(i,root,group,rate,span=0):
    f=440*2**((root-69)/12);rng=np.random.default_rng(20261210+i*131+root);top=limit(span,rate)
    if group in ONE_SHOT:
        duration={'ep':1.65,'guitar':1.15,'bass':1.05,'bell':1.2,'noise':.46,'hit':.45}[group]
        t=np.arange(round(rate*duration))/rate
        out=np.zeros_like(t)
        if group=='noise':
            noise=rng.normal(0,1,len(t));out=(noise-np.roll(noise,1)*(.2+.07*(i%9)))*np.exp(-t*(7+i%13))
        elif group=='hit' and i in (124,125,126):
            out=np.sin(2*math.pi*((44+i%9)*t+2.5*(1-np.exp(-t/.025))))*np.exp(-t*11)
        else:
            for h in range(1,19):
                ratio=h*(1+.00015*(i%13)*h) if group in ('bell','ep') else h
                if ratio*f>=top:break
                shape=taper(ratio*f,top)/(h**({'ep':1.3,'bass':1.65,'bell':1.15,'guitar':1.04,'hit':1.23}[group]))
                phase=rng.uniform(-.2,.2);a=shape*(.45+.55*abs(math.sin(h*(.15+.026*(i%21)))))
                decay=2.6+.3*(i%7)+h*(.45 if group in ('bell','ep') else 1.3)
                out+=a*np.sin(2*math.pi*ratio*f*t+phase)*np.exp(-t*decay)
        out*=(1-np.exp(-t/.0009))*np.clip((duration-t)/.04,0,1)
        return out,{}
    cycles=17;period=round(cycles*rate/f);phase=np.arange(period)*cycles*2*math.pi/period
    out=np.zeros_like(phase)
    for h in range(1,min(400,int(top/f))+1):
        hz=h*f
        if group=='organ': a=(1 if h in (1,2,3,4,6,8) else .025)/h**(.65+(i%4)*.12)
        elif group=='flute':a=(1 if h%2 else .28)/h**2.1
        elif group=='voice':a=(.23+1.4*math.exp(-((hz-(600+22*(i%9)))/240)**2)+2.1*math.exp(-((hz-1350)/240)**2)+.6*math.exp(-((hz-2620)/380)**2))/h
        elif group=='reed':a=(1 if h%2 else .26)/h**.9
        elif group in ('string','brass'):a=(.66+.34*abs(math.cos(h*(i%5+1)*.29)))/h**(.89 if group=='brass' else 1.14)
        elif i in (89,93,94):a=math.sin(math.pi*h*{89:.5,93:.25,94:.1}[i])/h
        elif i==98:a=(math.sin(h*math.pi/2)/h**2 if h%2 else 0)
        elif i==99:a=float(h==1)
        else:a=(.23+.77*abs(math.sin(h*(i%17+1)*.35)))/h
        out+=a*taper(hz,top)*np.sin(h*phase+.11*(i%7)*math.sin(h))
    return out,dict(loopStart=0,loopEnd=period,tune=1200*math.log2(f/(cycles*rate/period)))

def fill(bank,rate,quantize):
    if len(NAMES)!=146:raise ValueError('incomplete melodic slot names')
    for i,label in enumerate(NAMES):
        if str(i) in bank.meta['sounds']:continue
        group=next((name for name,values in GROUPS.items() if i in values),'wave')
        layout=[(60,0,127)] if i in FIXED else zones_of(SHOT_ROOTS if group in ONE_SHOT else LOOP_ROOTS)
        zones=[]
        for n,lo,hi in layout:
            x,pars=generate(i,n,group,rate,0 if i in FIXED else hi-n);idx=bank.sample(quantize(.7*x/max(.00001,max(abs(x)))),rate)
            zones.append(zone(idx,n,lo,hi,fixed=i in FIXED,**pars))
        bank.sound(i,label,zones)
    for n in range(1,90):
        rng=np.random.default_rng(10000+n);kick=n in (1,2,3,45,46,47);snare=n in (*range(4,8),*range(48,56))
        cym=n in (11,12,13,14,15,22,24,27,59,63,64,65,69,74)
        sec=.72 if n in (12,14,15,24) else .35
        t=np.arange(round(rate*sec))/rate;noise=rng.normal(size=len(t));hp=noise-np.roll(noise,1)
        if kick:x=np.sin(2*np.pi*((40+3*(n%7))*t+2.3*(1-np.exp(-t/.022))))*np.exp(-t*(9+n%4))
        elif snare:x=(.55*np.sin(2*np.pi*(155+4*n)*t)*np.exp(-t*17)+.38*noise*np.exp(-t*(13+n%4)))
        elif cym:x=hp*np.exp(-t*(7 if sec>.5 else 28))
        elif n in (21,30):x=hp*np.exp(-t*38)*(.55+.45*np.cos(2*np.pi*80*t)**2)
        else:
            f=100+((n*71)%620);x=(np.sin(2*np.pi*f*t)+.4*np.sin(2*np.pi*f*1.608*t)+.18*hp*np.exp(-t*47))*np.exp(-t*(12+n%16))
        x*=np.minimum(1,(sec-t)/.018)
        idx=bank.sample(quantize(.78*x/max(abs(x))),rate)
        bank.sound('drum:'+str(n),'Libre drum '+str(n),[zone(idx,60,fixed=True)])
