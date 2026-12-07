(() => {
 'use strict';
 const config=window.SITE_CONFIG||{};
 const configured=Boolean(window.firebase&&config.firebase?.projectId==='usedcar-myanmar');
 let auth=null,db=null;
 if(configured){try{firebase.initializeApp(config.firebase);auth=firebase.auth();db=firebase.firestore()}catch(error){console.error('USED CAR Firebase initialization failed:',error.code||error.message)}}
 const client=auth&&db?{}:null;
 const regions=['Ayeyarwady Region','Bago Region','Chin State','Kachin State','Kayah State','Kayin State','Magway Region','Mandalay Region','Mon State','Nay Pyi Taw Union Territory','Rakhine State','Sagaing Region','Shan State','Tanintharyi Region','Yangon Region'];
 let state={session:null,admin:false,owner:false,profile:null,ready:false,profileError:false},version=0;
 const fv=()=>firebase.firestore.FieldValue;
 const doc=(collection,id)=>db.collection(collection).doc(String(id));
 const current=()=>{if(!auth?.currentUser)throw Error('Please sign in again.');return auth.currentUser};
 const result=async fn=>{try{return {data:await fn(),error:null}}catch(error){return {data:null,error}}};
 const sessionFor=user=>user?{user:{id:user.uid,email:user.email}}:null;
 const getRow=s=>s.exists?{...s.data(),id:s.id}:null;
 const sorted=(rows,ascending=false)=>rows.sort((a,b)=>{const value=v=>v?.toMillis?v.toMillis():typeof v==='number'?v:Date.parse(v||'')||0;return (ascending?1:-1)*(value(a.created_at)-value(b.created_at))||String(a.id).localeCompare(String(b.id))});
 const emit=()=>window.dispatchEvent(new CustomEvent('cloud-auth-change',{detail:state}));
 async function sync(user){
  const revision=++version,session=sessionFor(user);
  const same=Boolean(user&&state.session?.user.id===user.uid);
  state=same?{...state,session,ready:false}:{session,admin:false,owner:false,profile:null,ready:!user,profileError:false};emit();
  if(!user||!client)return;
  const [ownerResult,managerResult,profileResult]=await Promise.allSettled([
   doc('owners',user.uid).get(),doc('usedcar_order_managers',user.uid).get(),doc('usedcar_profiles',user.uid).get()
  ]);
  if(revision!==version||auth.currentUser?.uid!==user.uid)return;
  const owner=ownerResult.status==='fulfilled'&&ownerResult.value.data()?.enabled===true;
  const admin=owner||(user.emailVerified&&managerResult.status==='fulfilled'&&managerResult.value.data()?.enabled===true);
  let profile=profileResult.status==='fulfilled'?getRow(profileResult.value):null;
  let profileError=profileResult.status==='rejected';
  if(profile&&user.emailVerified&&!profile.confirmed){
   try{await doc('usedcar_profiles',user.uid).update({confirmed:true});profile={...profile,confirmed:true}}catch(error){profileError=true;console.warn('Profile verification sync failed',error.code)}
  }
  if(revision!==version||auth.currentUser?.uid!==user.uid)return;
  state={session,admin:Boolean(admin),owner,profile,ready:true,profileError};emit();
 }
 function requireClient(){if(!client)throw Error('Firebase is not connected. Check firebase-config.js and the internet connection.');return client}
 async function saveProfile(user,p){
  const username=String(p.username||'').trim().toLowerCase(),full_name=String(p.full_name||'').trim(),region=String(p.region||'');
  if(!/^[a-z0-9_]{3,30}$/.test(username)||!full_name||full_name.length>120||!regions.includes(region))throw Error('Enter a valid Member ID, name and region.');
  const ref=doc('usedcar_profiles',user.uid),old=await ref.get();
  const data={username,full_name,region,email:user.email||'',confirmed:Boolean(user.emailVerified)};
  if(old.exists){if(old.data().username!==username)throw Error('Your Member ID cannot be changed.');await ref.update(data)}
  else{const batch=db.batch();batch.set(ref,data);batch.set(doc('usedcar_member_ids',username),{uid:user.uid});await batch.commit()}
 }
 function wrap(fn){return result(fn)}
 if(client){
 client.auth={
  async signInWithPassword({email,password}){return wrap(async()=>{const c=await auth.signInWithEmailAndPassword(email,password);await sync(c.user);return {session:sessionFor(c.user)}})},
  async signUp({email,password,options}){return wrap(async()=>{const c=await auth.createUserWithEmailAndPassword(email,password);let warning='';try{await saveProfile(c.user,options?.data?.usedcar||{})}catch(e){warning=' Account created, but profile could not be saved. Open My account to complete your profile with a unique Member ID.'}try{await c.user.sendEmailVerification()}catch(e){warning+=' Verification email could not be sent; use My account to resend.'}await sync(c.user);return {session:sessionFor(c.user),warning}})},
  async resetPasswordForEmail(email){return wrap(async()=>{try{await auth.sendPasswordResetEmail(email)}catch(e){if(e.code!=='auth/user-not-found')throw e}return null})},
  async signOut(){return wrap(async()=>{await auth.signOut();await sync(null);return null})}
 };
 // Small compatibility layer for the existing UI: only known collections and operations are allowed.
 client.from=function(collection){
  if(!['usedcar_vehicles','usedcar_requests'].includes(collection))throw Error('Unsupported collection.');
  const filters=[];let op='select',payload=null,ascending=false;
  const q={select(){op='select';return q},eq(key,value){filters.push([key,value]);return q},order(key,opts){if(key!=='created_at')throw Error('Unsupported sort.');ascending=Boolean(opts?.ascending);return q},insert(value){op='insert';payload=value;return q},update(value){op='update';payload=value;return q},delete(){op='delete';return q},then(resolve,reject){return wrap(async()=>{
   let ref=db.collection(collection);
   if(op==='select'){for(const [k,v] of filters)ref=ref.where(k==='id'?firebase.firestore.FieldPath.documentId():k,'==',v);return sorted((await ref.get()).docs.map(getRow),ascending)}
   if(op==='insert'){
    const data={...payload,created_at:fv().serverTimestamp()};
    if(collection==='usedcar_requests'){const u=current(),p=getRow(await doc('usedcar_profiles',u.uid).get());if(!p)throw Error('Complete your member profile first.');Object.assign(data,{requester_id:u.uid,requester_name:p.full_name,requester_region:p.region,status:'Requested',owner_response:'',vehicle_id:null})}
    const added=await ref.add(data);return {id:added.id};
   }
   if(collection!=='usedcar_vehicles'||filters.length!==1||filters[0][0]!=='id')throw Error('Unsupported write.');
   const target=doc(collection,filters[0][1]);if(op==='update')await target.update({...payload,updated_at:fv().serverTimestamp()});else if(op==='delete')await target.delete();return null;
  }).then(resolve,reject)}};return q;
 };
 client.rpc=(name,p={})=>wrap(async()=>{
  const u=current();
  switch(name){
   case 'usedcar_complete_profile':await saveProfile(u,{username:p.member_id,full_name:p.member_name,region:p.member_region});return null;
   case 'usedcar_list_members':{
    if(!state.owner)throw Error('Owner access required.');
    const [profiles,managers]=await Promise.all([db.collection('usedcar_profiles').get(),db.collection('usedcar_order_managers').get()]);
    const enabled=new Set(managers.docs.filter(d=>d.data().enabled===true).map(d=>d.id));
    const page=Math.max(0,Number(p.page_number)||0);
    return profiles.docs.map(d=>({...getRow(d),role:d.id===u.uid?'owner':enabled.has(d.id)?'admin':'member'})).sort((a,b)=>String(a.username).localeCompare(String(b.username))).slice(page*50,(page+1)*50);
   }
   case 'usedcar_set_member_admin':{
    if(!state.owner||p.target_user===u.uid)throw Error('Owner access required.');
    if(p.make_admin)await doc('usedcar_order_managers',p.target_user).set({enabled:true});else await doc('usedcar_order_managers',p.target_user).delete();return null;
   }
   case 'usedcar_list_requests':{
    if(!state.admin)throw Error('Manager access required.');
    let ref=db.collection('usedcar_requests');if(!state.owner)ref=ref.where('requester_id','==',u.uid);return sorted((await ref.get()).docs.map(getRow)).slice(0,200);
   }
   case 'usedcar_respond_request':
    if(!state.owner)throw Error('Owner access required.');
    await doc('usedcar_requests',p.request_id).update({status:p.new_status,owner_response:p.response_text,vehicle_id:p.matched_vehicle,updated_at:fv().serverTimestamp()});return null;
   case 'usedcar_cancel_request':
    await doc('usedcar_requests',p.request_id).update({status:'Cancelled',updated_at:fv().serverTimestamp()});return null;
   default:throw Error('Unsupported operation.');
  }
 });
 }
 function mapVehicle(v){return {id:v.id,name:v.name,year:v.year,type:v.type,color:v.color,engine:v.engine,description:v.description,notes:v.notes,mileage:v.mileage,priceKRW:v.price_krw,status:v.status,r2Key:v.r2_key,image:v.image_url||'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA5MDAgNTIwIj48ZGVmcz48bGluZWFyR3JhZGllbnQgaWQ9ImIiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iI2U3ZTllMyIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2M0Y2NjMCIvPjwvbGluZWFyR3JhZGllbnQ+PGxpbmVhckdyYWRpZW50IGlkPSJjIiB4Mj0iMCIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiM2NTc4NjciLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMyNjNkMzAiLz48L2xpbmVhckdyYWRpZW50PjwvZGVmcz48cGF0aCBmaWxsPSJ1cmwoI2IpIiBkPSJNMCAwaDkwMHY1MjBIMHoiLz48Y2lyY2xlIGN4PSI3MjAiIGN5PSIxMDAiIHI9IjE5MCIgZmlsbD0iI2YzZjNlOSIgb3BhY2l0eT0iLjYiLz48ZWxsaXBzZSBjeD0iNDUxIiBjeT0iMzkzIiByeD0iMzA1IiByeT0iMjciIGZpbGw9IiMyNTM4MmQiIG9wYWNpdHk9Ii4xMyIvPjxwYXRoIGQ9Im0xNjUgMzI3IDQ1LTg5IDEzNy0xNyA3NS02NmgxNjFsMTA1IDk3IDUzIDI3IDEyIDgwSDE1NXoiIGZpbGw9InVybCgjYykiLz48cGF0aCBkPSJtMzYzIDIyOSA2OS02MWg2NnY2OHptMTQ4LTYxaDYzbDc0IDc2LTEzNy03eiIgZmlsbD0iI2JlY2RjNiIvPjxwYXRoIGQ9Im0xODggMjgyIDYyLTktMTcgMjctNTcgNnptNDY5LTkgNjcgMjAgNCAxOC01Ny04eiIgZmlsbD0iI2Y5ZWZjOSIvPjxwYXRoIGQ9Ik0yNjcgMzI3aDM1MCIgc3Ryb2tlPSIjOTFhMjkxIiBzdHJva2Utd2lkdGg9IjMiLz48ZyBmaWxsPSIjMjAyYjI1IiBzdHJva2U9IiNkM2Q4Y2YiIHN0cm9rZS13aWR0aD0iOSI+PGNpcmNsZSBjeD0iMjkyIiBjeT0iMzU5IiByPSI0OSIvPjxjaXJjbGUgY3g9IjYzOCIgY3k9IjM1OSIgcj0iNDkiLz48L2c+PGcgZmlsbD0iIzhhOTk4ZCI+PGNpcmNsZSBjeD0iMjkyIiBjeT0iMzU5IiByPSIyMyIvPjxjaXJjbGUgY3g9IjYzOCIgY3k9IjM1OSIgcj0iMjMiLz48L2c+PHRleHQgeD0iNDUwIiB5PSI0NjUiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZpbGw9IiM1MDYxNTEiIGZvbnQtZmFtaWx5PSJzYW5zLXNlcmlmIiBmb250LXNpemU9IjE1IiBsZXR0ZXItc3BhY2luZz0iMyI+SUxMVVNUUkFUSU9OIMK3IFZFSElDTEUgUEhPVE8gQ09NSU5HIFNPT048L3RleHQ+PC9zdmc+Cg==',photos:v.photos||[],imageAlt:v.name+', vehicle photo',illustration:false,sourceUrl:v.source_url,checkedOn:v.checked_on,published:v.published}}
 window.CloudApp={client,configured,regions,get state(){return state},requireClient,mapVehicle,
  async refresh(){requireClient();if(auth.currentUser){await auth.currentUser.reload();await auth.currentUser.getIdToken(true)}await sync(auth.currentUser);return state},
  async publicVehicles(){const {data,error}=await requireClient().from('usedcar_vehicles').select('*').eq('published',true).order('created_at',{ascending:false});if(error)throw error;return data.map(mapVehicle)},
  async signOut(){const {error}=await requireClient().auth.signOut();if(error)throw error},
  async resendVerification(){const u=current();if(u.emailVerified)return;await u.sendEmailVerification()},
  async uploadPhoto(file){
   if(!state.owner)throw Error('Owner access required.');
   const url=config.r2UploadUrl;if(!url||!url.startsWith('https://'))throw Error('The USED CAR R2 upload Worker is not connected yet. Set r2UploadUrl in firebase-config.js after deployment.');
   const u=current(),form=new FormData();form.append('file',file);
   const response=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+await u.getIdToken()},body:form});
   const body=await response.json().catch(()=>({}));if(!response.ok||!body.key)throw Error(body.error||'Image upload failed.');return body;
  }
 };
 if(client)auth.onAuthStateChanged(user=>sync(user).catch(error=>{console.error('Firebase permission check failed:',error.code||error.message)}));
})();
