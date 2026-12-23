// Cosine-weighted visibility from a Fibonacci sphere of orthographic shadow maps.
#include <cmath>
#include <vector>
#include <algorithm>
#include <cstdio>
using namespace std;
struct P { float x,y,z;
 P operator-(P a)const{return {x-a.x,y-a.y,z-a.z};}
 P operator*(float a)const{return {x*a,y*a,z*a};}
 float dot(P a)const{return x*a.x+y*a.y+z*a.z;}
 P cross(P a)const{return {y*a.z-z*a.y,z*a.x-x*a.z,x*a.y-y*a.x};}
};
int main(int argc,char**argv){
 if(argc<3)return 1;
 FILE* f=fopen(argv[1],"rb");int n,m;fread(&n,4,1,f);fread(&m,4,1,f);
 vector<P> p(n),normal(n),b(n);vector<int> ix(m*3);
 fread(p.data(),12,n,f);fread(normal.data(),12,n,f);fread(ix.data(),4,m*3,f);fclose(f);
 P mid={0,0,0};for(auto a:p)mid=mid-a;mid=mid*(-1.f/n);float rad=0;
 for(auto &a:p){a=a-mid;rad=max(rad,sqrt(a.dot(a)));}
 constexpr int W=1536;float scale=(W/2-4)/rad;vector<float>d(W*W),occ(n),sum(n);
 constexpr int rays=72;
 for(int j=0;j<rays;j++){
 float y=(j+.5f)*2/rays-1,s=sqrt(1-y*y),q=j*2.39996323f;
 P w={s*cosf(q),y,s*sinf(q)},u={-sinf(q),0,cosf(q)},v=w.cross(u);
 fill(d.begin(),d.end(),-1e6f);
 for(int i=0;i<n;i++)b[i]={p[i].dot(u)*scale+W/2,p[i].dot(v)*scale+W/2,p[i].dot(w)*scale};
 for(int i=0;i<m*3;i+=3){
 auto a=b[ix[i]],t=b[ix[i+1]],e=b[ix[i+2]],g=t-a,h=e-a;
 float det=g.x*h.y-g.y*h.x;if(abs(det)<.00001f)continue;
 int x1=max({a.x,t.x,e.x}),y1=max({a.y,t.y,e.y}),x0=ceil(min({a.x,t.x,e.x})),y0=ceil(min({a.y,t.y,e.y}));
 for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
 float r=((x-a.x)*h.y-(y-a.y)*h.x)/det,k=(g.x*(y-a.y)-g.y*(x-a.x))/det;
 if(r>=0&&k>=0&&r+k<=1)d[y*W+x]=max(d[y*W+x],a.z+g.z*r+h.z*k);
 }}
 for(int i=0;i<n;i++){
 float k=w.dot(normal[i]);if(k<.01)continue;
 int x=round(b[i].x+1.35f*u.dot(normal[i])),y=round(b[i].y+1.35f*v.dot(normal[i]));
 float dz=d[y*W+x]-b[i].z;
 sum[i]+=k;if(dz>1.25f)occ[i]+=k*(.55+.45/(1+dz/(.3f*scale)));
 }}
 for(int i=0;i<n;i++)occ[i]=powf(1-min(.79f,.94f*occ[i]/max(1.f,sum[i])),1.24f);
 f=fopen(argv[2],"wb");fwrite(occ.data(),4,n,f);fclose(f);
}
