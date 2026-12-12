"""Plot the measured attack correlations. Requires matplotlib."""
import argparse,json
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
p=argparse.ArgumentParser(description=__doc__);p.add_argument('report',type=Path);p.add_argument('output',type=Path);a=p.parse_args()
rows=json.loads(a.report.read_text())['byRoot'];notes=[r['key'] for r in rows]
fig,ax=plt.subplots(figsize=(10,4.6),layout='constrained')
for key,label,color,marker in [('source','PCM multisound','#536685','s'),('dry','Factory program, dry','#24684d','o'),('wet','Factory program, effects enabled','#9b5a31','^')]:
    ax.plot(notes,[r[key]['ncc'] for r in rows],marker=marker,color=color,lw=2.1,ms=5,label=label)
ax.set_title('Piano attacks compared with the supplied EXS recordings',loc='left',weight='bold',fontsize=15,pad=13)
ax.set_xlabel('Played MIDI key · 16-foot register');ax.set_ylabel('Normalized correlation');ax.set_xticks(notes)
low=min(r[k]['ncc'] for r in rows for k in ('source','dry','wet'))
# VERIFIED: correlations can be negative (wet MIDI 24 is -0.277); a fixed floor of 0 would cut those points off.
ax.set_ylim(min(-.02,low-.05),1.045);ax.set_xlim(22,116);ax.grid(axis='y',color='#d7dddd',lw=.7);ax.spines[['top','right']].set_visible(False)
ax.legend(loc='lower center',frameon=False,fontsize=9)
fig.savefig(a.output,dpi=150,facecolor='white')
