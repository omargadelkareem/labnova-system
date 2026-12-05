#!/usr/bin/env node
// One-time owner bootstrap. Uses the developer's Firebase CLI login, never a web client secret.
import {spawnSync} from 'node:child_process';
const project='labnova-33785';
const instance='labnova-33785-default-rtdb';
const lab='labnova-main';
const uid='07gFnlur1mUrwRCITYz6u0fjrgQ2';
const path='/platformAdmins/'+uid;
console.log('Labnova first-admin setup');
console.log('Project:',project,'Database:',instance,'UID:',uid);
console.log('This writes only:',path);
const cmd=process.platform==='win32'?'firebase.cmd':'firebase';
const args=['database:set',path,'--data',JSON.stringify({active:true}),'--project',project,'--instance',instance,'--confirm'];
const result=spawnSync(cmd,args,{stdio:'inherit',shell:process.platform==='win32'});
if(result.error){console.error('Firebase CLI could not run:',result.error.message);process.exit(1)}
if(result.status!==0){console.error('Bootstrap failed. Confirm firebase login, project access and CLI version.');process.exit(result.status||1)}
console.log('Platform owner permission written. Deploy database rules, then sign in with the matching Firebase Auth account.');
