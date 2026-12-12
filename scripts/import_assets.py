"""Build a private playable DMW1 pack from folders, raw MIDI and ZIP archives."""
import argparse
import json
from pathlib import Path
from banks import add_banks
from pack import Pack
from classics_waves import wave_map
from pcm_rom import import_rom
from sources import members,digest
from wav_import import import_wavs


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('inputs',nargs='+')
    p.add_argument('-o','--output',required=True)
    p.add_argument('--patches-only',action='store_true',help='Import banks and foreign objects while retaining the base PCM')
    p.add_argument('--base',type=Path,help='Layer inputs over an existing DMW1 pack')
    p.add_argument('--wav-map',type=Path,help='JSON array of file, root, lo, hi and optional loop/velocity fields')
    p.add_argument('--wav-key',default='capture',help='Use 0 for standalone replacement piano multisound')
    p.add_argument('--wav-label',default=None,help='Display name of the imported WAV set')
    p.add_argument('--report',type=Path)
    a=p.parse_args()
    items=list(members(a.inputs))
    pack=Pack.read(a.base) if a.base else Pack('Imported workstation','user-supplied')
    pack.meta.update(label='Imported workstation',provenance='user-supplied')
    files={Path(n.split('!')[-1]).name.lower():b for n,b in items}
    if not a.patches_only and 'plus+1_lsb.bin' in files:import_rom(pack,files)
    add_banks(pack,items)
    if any(b['model']=='i3' for b in pack.meta['banks']):pack.meta['i3Map']=wave_map()
    if not a.patches_only:import_wavs(pack,items,json.loads(a.wav_map.read_text()) if a.wav_map else None,a.wav_key,a.wav_label or ('EXS piano capture' if any(n.lower().endswith('.exs') for n,_ in items) else 'Local WAVs'))
    pack.meta['sources']+=[dict(member=n,bytes=len(b),sha256=digest(b)) for n,b in items]
    pack.write(a.output)
    report=dict(sounds=len(pack.meta['sounds']),waveforms=len(pack.meta['samples']),pcmBytes=len(pack.pcm),
        banks=[{k:b[k] for k in ('id','label','model','sources')} | dict(programs=len(b['programs']),
        combinations=len(b['combis']),sequence='sequence' in b) for b in pack.meta['banks']],
        foreign=[{k:v for k,v in b.items() if k!='data'} for b in pack.meta['foreign']],
        captureZones=pack.meta['sounds'].get(a.wav_key,[]))
    if a.report:a.report.write_text(json.dumps(report,indent=2)+'\n')
    print(f"{len(report['banks'])} banks, {report['sounds']} multisounds/drums, {report['waveforms']} waveforms")

if __name__=='__main__':main()
