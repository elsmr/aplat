// Bit-sliced per-pixel drive engine vs a scalar reference (Paperboy rule: restart 4-scan count on change).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <math.h>
#define W 1872
#define H 1404
#define T 16            // rows per tile
#define VW 117          // 16-bit words per row
typedef uint16_t u;
static u img[H][VW],dir_[H][VW],c[3][H][VW]; // c = remaining scans, 0..7
static uint8_t rd[H][W],rc[H][W];
static uint8_t live[H/T+1][VW];
static int N=7,IL=0,fno=0;
static long words,tiles,rows,err;
static void setpx(int x,int y,int v){ if(x<0||y<0||x>=W||y>=H)return; u m=1<<(x&15); if(v)img[y][x>>4]|=m; else img[y][x>>4]&=~m; }
static void rect(int x,int y,int w,int h,int v){ for(int j=y;j<y+h;j++)for(int i=x;i<x+w;i++)setpx(i,j,v); }
static uint32_t rs=1; static uint32_t rnd(void){rs^=rs<<13;rs^=rs>>17;rs^=rs<<5;return rs;}
static void scan(void){
  words=tiles=rows=0; fno++;
  for(int ty=0;ty<(H+T-1)/T;ty++){ int rl=0; for(int x=0;x<VW;x++){
    int y1=(ty+1)*T>H?H:(ty+1)*T,dirty=0,any=0;
    for(int y=ty*T;y<y1;y++) if(img[y][x]!=dir_[y][x]){dirty=1;break;}
    if(!dirty&&!live[ty][x]) continue;
    tiles++; rl=1;
    for(int y=ty*T;y<y1;y++){ if(IL&&((y^fno)&1)){any|=c[0][y][x]|c[1][y][x]|c[2][y][x]|(img[y][x]^dir_[y][x]);continue;} words++;
      u n=img[y][x],d=n^dir_[y][x],k0=c[0][y][x],k1=c[1][y][x],k2=c[2][y][x];
      k0=(k0&~d)|((N&1)?d:0); k1=(k1&~d)|((N&2)?d:0); k2=(k2&~d)|((N&4)?d:0);
      u a=k0|k1|k2,black=a&~n,white=a&n,b1=a&~k0,b2=b1&~k1;
      k0^=a; k1^=b1; k2^=b2;                                 // 3-bit decrement where active
      c[0][y][x]=k0;c[1][y][x]=k1;c[2][y][x]=k2;dir_[y][x]=n; any|=k0|k1|k2;
      for(int b=0;b<16;b++){ int X=x*16+b,p=(n>>b)&1; if(p!=rd[y][X]){rd[y][X]=p;rc[y][X]=N;}
        int o=rc[y][X]?(p?2:1):0; if(rc[y][X])rc[y][X]--; int g=((black>>b)&1)|(((white>>b)&1)<<1); if(o!=g)err++; }
    }
    live[ty][x]=any!=0; } if(rl)rows+=T; }
}
static void reset(void){memset(img,0xff,sizeof img);memset(dir_,0xff,sizeof dir_);memset(c,0,sizeof c);memset(rd,1,sizeof rd);memset(rc,0,sizeof rc);memset(live,0,sizeof live);}
static void text(int x,int y,int w,int h,int off){ for(int j=0;j<h;j++){int l=(j+off)/40,r=(j+off)%40; if(r>=26)continue; for(int i=0;i<w;i++){uint32_t s=(uint32_t)(l*7919+(i/14)*104729); s^=s>>7; s*=2654435761u; int gx=i%14,b=(s>>((gx/3)+(r/5)*4))&1; if(gx>=12)b=0; setpx(x+i,y+j,!b);} } }
typedef void(*sc)(int);
static void s_bar(int f){rect(200,600,8*f+1,40,0);}
static void s_card(int f){rect(0,400,W,376,1);int x=100+12*f;rect(x,400,584,376,0);rect(x+4,404,576,368,1);text(x+40,440,500,300,0);}
static void s_scrollcard(int f){rect(600,300,600,800,1);text(600,300,600,800,f*6);}
static void s_scrollfull(int f){memset(img,0xff,sizeof img);text(60,0,1750,H,f*6);}
static void s_wipe(int f){rect(0,0,W,24*f>H?H:24*f,0);}
static const uint8_t B[4][4]={{0,8,2,10},{12,4,14,6},{3,11,1,9},{15,7,13,5}};
static void vid(int x0,int y0,int w,int h,int f){for(int y=0;y<h;y++)for(int x=0;x<w;x++){double v=.5+.25*sin((x+f*7)/90.)+.25*sin((y+f*5)/70.+x/200.);setpx(x0+x,y0+y,v*16>B[y&3][x&3]+.5);}}
static void s_vid(int f){vid(500,300,854,480,f);} static void s_vidfull(int f){vid(0,0,W,H,f);}
static void s_noise(int f){for(int y=0;y<H;y++)for(int x=0;x<VW;x++)img[y][x]=rnd();}
int main(void){ struct{const char*n;sc f;}S[]={{"bar grows",s_bar},{"card 584x376 slides",s_card},{"text scroll 600x800",s_scrollcard},{"page wipe",s_wipe},{"dithered video 854x480",s_vid},{"text scroll full screen",s_scrollfull},{"dithered video full",s_vidfull},{"random noise full",s_noise}};
 for(int m=0;m<2;m++){IL=m;N=m?4:7;printf("\n%s, %d scans per pixel = %.0f ms\n%-26s %7s %7s %8s %8s %8s %8s %7s\n",m?"INTERLACED (each row 30x/s)":"PROGRESSIVE (each row 60x/s)",N,N*(m?33.3:16.7),"","active%","rows%","rd MB/s","wr MB/s","S3 load","P4 load","errors");
 for(int s=0;s<8;s++){reset();err=0;double t=0,r=0,tl=0;int F=50;for(int f=0;f<F;f++){S[s].f(f);scan();t+=words;r+=rows;tl+=tiles;}
  double w=t/F,R=w*2*5*60/1e6,Wr=w*2*4*60/1e6; printf("%-26s %6.1f%% %6.1f%% %8.1f %8.1f %7.0f%% %7.0f%% %7ld\n",S[s].n,100*tl/F/(88*VW),100*r/F/1408,R,Wr,100*(R/84+Wr/49),100*(R/181+Wr/180),err);} } }
