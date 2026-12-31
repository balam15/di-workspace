import test from 'node:test';
import assert from 'node:assert/strict';
import {containerRuntime,runtimeFields,allocateContainerNetworks} from '../src/lib/container-network.ts';
test('known application plus runtime preserves automatic network allocation',()=>{
 assert.equal(containerRuntime('Strapi | Podman'),'podman');
 assert.deepEqual(runtimeFields('Nexus Repository | Docker Swarm'),['docker0','docker_gwbridge','docker_swarm','docker_ingress']);
 assert.equal(allocateContainerNetworks({platform:'Strapi | Podman',env:'DEV'},[]).docker0,'3.0.1.1/24');
 assert.deepEqual(runtimeFields('Amazon RDS'),[]);
});
test('changing primary product alone does not revalidate an unchanged legacy bridge',()=>{
 const previous={id:'a',platform:'Podman',env:'DEV',project:'NGA',app:'Strapi',docker0:'legacy'};
 assert.equal(allocateContainerNetworks({...previous,platform:'Strapi | Podman'},[],previous,false).docker0,'legacy');
});
