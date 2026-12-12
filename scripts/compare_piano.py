"""Measure 16 source attacks. Run piano-proof.mjs before this script. Requires NumPy and SciPy."""
import argparse,json,math,wave
from pathlib import Path
import numpy as np
from scipy.signal import correlate
from scipy.io.wavfile import read

def mono(path):
    sr,x=read(path)
    if sr!=44100: raise ValueError('unexpected rate')
    return x.astype(float).mean(axis=1)/32768

def match(pred,ref):
    # Fixed 256 ms opening, permit either direction of latency up to 128 frames.
    head=128
    n=min(11290,len(ref)-2*head)
    y=pred[head:head+n].copy();y-=y.mean()
    x=ref[:n+2*head]
    if len(x)!=n+2*head:raise ValueError('reference too short')
    xsum=np.r_[0.,np.cumsum(x)];xx=np.r_[0.,np.cumsum(x*x)]
    energy=xx[n:]-xx[:-n]-(xsum[n:]-xsum[:-n])**2/n
    denom=np.sqrt(np.maximum(energy*(y@y),1e-36))
    coeff=correlate(x,y,mode='valid')/denom
    j=int(np.argmax(coeff))
    return dict(frames=n,ncc=round(float(coeff[j]),5),lagFrames=j-head)

def fundamental(x,sr,expected):
    # Constrained autocorrelation around the expected fundamental, with parabolic peak.
    from scipy.signal import fftconvolve
    y=x[int(sr*.04):int(sr*.26)].copy();y-=y.mean()
    # Normalize the lag by the energies in the two overlapping sections.
    ac=fftconvolve(y,y[::-1])[len(y)-1:];e=np.r_[0.,np.cumsum(y*y)]
    lags=np.arange(max(2,int(sr/expected*.94)),min(len(y)//2,int(sr/expected*1.07))+1)
    v=ac[lags]/np.sqrt(np.maximum(1e-32,e[len(y)-lags]*(e[-1]-e[lags])))
    q=int(np.argmax(v))
    if q in [0,len(lags)-1]:return None
    den=v[q-1]-2*v[q]+v[q+1]; delta=.5*(v[q-1]-v[q+1])/den if den else 0
    return round(float(sr/(lags[q]+delta)),3)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('dir',type=Path);p.add_argument('--report',type=Path,required=True)
    p.add_argument('--audition',type=Path,required=True);a=p.parse_args();info=json.loads((a.dir/'takes.json').read_text());rows=[]
    for n in info['windows']:
        ref=mono(a.dir/f'ref-{n}.wav');target=440*2**((n-12-69)/12);f=fundamental(ref,44100,target)
        row=dict(key=n,expectedHz16ft=round(target,3),referenceHz=f)
        for take in ['source','dry','wet']:
            y=mono(a.dir/f'{take}-{n}.wav');freq=fundamental(y,44100,target)
            row[take]=match(y,ref)|dict(estimatedHz=freq)
            if f and freq:row[take]['deltaCents']=round(1200*math.log2(freq/f),2)
        rows.append(row)
    with wave.open(str(a.audition),'wb') as out:
        out.setparams((2,2,44100,0,'NONE','PCM'));frame=0
        for i,take in enumerate(info['phrases']):
            if i:out.writeframes(bytes(44100*4));frame+=44100
            take['startSeconds']=round(frame/44100,3)
            with wave.open(str(a.dir/f"phrase-{take['id']}.wav"),'rb') as w:
                out.writeframes(w.readframes(w.getnframes()));frame+=w.getnframes()
            take['endSeconds']=round(frame/44100,3)
    report=dict(rate=44100,attackFrames=11290,searchLagFrames=128,velocity=100,windowStartFrame=128,
                reference='PCM from 16 supplied EXS24 root WAVs, independent of the Plus+1 dump; recording chain unknown',
                byRoot=rows,phrases=info['phrases'])
    a.report.write_text(json.dumps(report,indent=2)+'\n')
    print('key   source     dry      wet    reference Hz')
    for r in rows:print(r['key'],r['source']['ncc'],r['dry']['ncc'],r['wet']['ncc'],r['referenceHz'])
    print(info['phrases'])

if __name__=='__main__':main()
