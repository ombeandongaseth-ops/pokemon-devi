const http=require("http"),fs=require("fs");
const API="https://pokeapi.co/api/v2/";
const ART="https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/";
const salons={},cache=new Map();
const get=async u=>{u=u.startsWith("http")?u:API+u;if(cache.has(u))return cache.get(u);const r=await fetch(u,{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error(r.status);const j=await r.json();cache.set(u,j);return j};
const frDe=o=>(o.names.find(n=>n.language.name==="fr")||{}).name;
const fr=async r=>frDe(await get(r.url))||r.name;
const norm=s=>String(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9♀♂]/g,"");
const hasard=a=>a[Math.floor(Math.random()*a.length)];
const CATS=["Talent","Catégorie","Pokédex","Cri","Évolution","Types","Mensurations"];
let total=1025;

async function question(cat,pris){
  const id=1+Math.floor(Math.random()*total);
  if(pris.includes(id))return;
  const sp=await get("pokemon-species/"+id),nom=frDe(sp),p=await get("pokemon/"+id);
  if(!nom)return;
  const q={id,nom,cat,img:ART+id+".png"};
  if(cat==="Talent")q.indice="Talents : "+(await Promise.all(p.abilities.map(a=>fr(a.ability)))).join(" / ");
  if(cat==="Catégorie")q.indice=sp.genera.find(g=>g.language.name==="fr")?.genus;
  if(cat==="Pokédex"){const t=sp.flavor_text_entries.filter(e=>e.language.name==="fr");if(t.length)q.indice=hasard(t).flavor_text.replace(/\s+/g," ").replace(new RegExp(nom,"gi"),"???")}
  if(cat==="Cri"&&p.cries?.latest){q.son=p.cries.latest;q.indice="Écoute son cri"}
  if(cat==="Évolution"&&sp.evolves_from_species){
    const c=await get(sp.evolution_chain.url);
    const trouver=n=>n.species.name===sp.name?n:n.evolves_to.map(trouver).find(Boolean);
    const d=trouver(c.chain)?.evolution_details.at(-1);
    if(d){
      const t=[{"level-up":"Montée de niveau",trade:"Échange","use-item":"Utilisation d’un objet"}[d.trigger.name]||"Condition spéciale"];
      if(d.min_level)t.push("niveau "+d.min_level);
      for(const k of ["item","held_item","known_move","location","trade_species","party_species"])if(d[k])t.push(await fr(d[k]));
      if(d.min_happiness)t.push("grande amitié");
      if(d.time_of_day)t.push(d.time_of_day==="day"?"le jour":"la nuit");
      q.indice="Évolution : "+t.join(", ");
    }
  }
  if(cat==="Types")q.indice="Type : "+(await Promise.all(p.types.map(t=>fr(t.type)))).join(" / ");
  if(cat==="Mensurations")q.indice="Taille : "+p.height/10+" m, poids : "+p.weight/10+" kg";
  if(!q.indice)return;
  q.types=await Promise.all(p.types.map(t=>fr(t.type)));
  return q;
}

// 3 choix cachés par joueur ; la règle de la manche est la même pour les deux
async function tirer(s,j){
  j.choix=[];
  if(j.equipe.length>=6)return;
  const cat=s.regles[j.equipe.length],choix=[];
  const pris=j.equipe.map(e=>e.id);
  for(let i=0;i<60&&choix.length<3;i++){try{const q=await question(cat,[...pris,...choix.map(c=>c.id)]);if(q)choix.push(q)}catch{}}
  j.choix=choix;
}
const vue=(s,code,i)=>({code,moi:i,regles:s.regles,rates:s.joueurs[i].rates||[],
  joueurs:s.joueurs.map(j=>({pseudo:j.pseudo,equipe:j.equipe})),
  fini:s.joueurs.length===2&&s.joueurs.every(j=>j.equipe.length===6),
  choix:s.joueurs.length===2?s.joueurs[i].choix.map(c=>({indice:c.indice,son:!!c.son})):[]});

async function agir(d){
  const pseudo=String(d.pseudo||"").trim().slice(0,20);
  if(d.action==="creer"||d.action==="rejoindre"){
    if(!pseudo)return{erreur:"Choisis un pseudo."};
    let code=String(d.code||"").toUpperCase();
    if(d.action==="creer"){code=Math.random().toString(36).slice(2,7).toUpperCase();salons[code]={joueurs:[],vu:Date.now(),regles:[...CATS].sort(()=>Math.random()-.5).slice(0,6)}}
    const s=salons[code];
    if(!s||s.joueurs.length>1)return{erreur:"Salon introuvable ou complet."};
    const jeton=Math.random().toString(36).slice(2),i=s.joueurs.push({pseudo,jeton,equipe:[],choix:[]})-1;
    if(i===1)await Promise.all(s.joueurs.map(j=>tirer(s,j)));
    return{jeton,...vue(s,code,i)};
  }
  const s=salons[d.code],i=s?s.joueurs.findIndex(j=>j.jeton===d.jeton):-1;
  if(i<0)return{erreur:"Partie expirée. Recharge la page."};
  s.vu=Date.now();
  const j=s.joueurs[i];
  if(d.action==="choisir"&&d.n===j.equipe.length&&j.choix[d.k]&&!j.occupe){
    j.occupe=true;
    const c=j.choix[d.k];j.equipe.push({id:c.id,nom:c.nom,img:c.img,types:c.types});
    (j.rates||(j.rates=[])).push(j.choix.map((x,k)=>({nom:x.nom,img:x.img,indice:x.indice,k})).filter(x=>x.k!==Number(d.k)));
    await tirer(s,j);j.occupe=false;
  }
  if(d.action==="relancer"&&s.joueurs.length===2&&!j.choix.length&&!j.occupe){j.occupe=true;await tirer(s,j);j.occupe=false}
  return vue(s,d.code,i);
}

http.createServer(async(req,res)=>{
  const u=new URL(req.url,"http://x");
  const envoyer=(type,corps,code=200)=>{res.writeHead(code,{"Content-Type":type,"Cache-Control":"no-store"});res.end(corps)};
  try{
    if(req.method==="POST"&&u.pathname==="/api"){
      let b="";for await(const c of req){b+=c;if(b.length>2000)return req.destroy()}
      return envoyer("application/json",JSON.stringify(await agir(JSON.parse(b))));
    }
    if(u.pathname==="/son"){
      const j=salons[u.searchParams.get("code")]?.joueurs.find(j=>j.jeton===u.searchParams.get("jeton"));
      const son=j?.choix[u.searchParams.get("k")]?.son;
      if(!son)return envoyer("text/plain","",404);
      return envoyer("audio/ogg",Buffer.from(await(await fetch(son)).arrayBuffer()));
    }
    const f={"/":"index.html","/solo.html":"solo.html"}[u.pathname];
    if(f)return envoyer("text/html; charset=utf-8",fs.readFileSync(__dirname+"/"+f));
    envoyer("text/plain","Introuvable",404);
  }catch{envoyer("text/plain","Erreur",500)}
}).listen(process.env.PORT||3000);
setInterval(()=>{for(const c in salons)if(Date.now()-salons[c].vu>36e5)delete salons[c]},6e5);
get("pokemon-species?limit=1").then(r=>total=r.count).catch(()=>{});
