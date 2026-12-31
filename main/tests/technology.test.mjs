import assert from "node:assert/strict";
import test from "node:test";
import { technology, technologyGroups, projectGroups, platformFamilies } from "../src/lib/technology.ts";
import { cols } from "../src/lib/model.ts";
test("versioned operating systems retain original label and map the correct brand",()=>{
 for (const [value, icon] of [["Red Hat Enterprise Linux 9.4 (64-bit)","rhel"],["Windows Server 2022","windows"],["Ubuntu 24.04 LTS","ubuntu"],["Rocky Linux 9","rocky"],["Oracle Linux 8","oracle-linux"],["RHCOS 4.20","rhel"],["Debian 12","debian"]]) {
  assert.equal(technology(value,"os").icon,icon);assert.equal(technology(value,"os").text,value);
 }
});
test("OpenShift, Anthos, Docker Swarm, Docker and Podman are distinct families",()=>{
 for (const [value,icon,family] of [["OCP CaaS","openshift","OpenShift"],["Anthos","anthos","Anthos"],["Docker Swarm","docker","Docker Swarm"],["Docker","docker","Docker"],["Podman","podman","Podman"],["Hyper-V","hyper-v","Hyper-V"]]) {
  assert.equal(technology(value,"platform").icon,icon);assert.equal(technology(value,"platform").family,family);
 }
});
test("unknown and combined products do not receive fabricated logos",()=>{
 for(const value of ["", "Unknown", "Docker + Podman", "Docker/Podman", "My custom platform", "../../docker.svg", "<svg onload=bad>"]) {
  assert.equal(technology(value,"platform").icon,null);
 }
 assert.equal(technology("Nexus","platform").icon,"nexus");
});
test("summary groups versions without modifying records and includes unknowns",()=>{
 const rows=[{os:"Ubuntu 22.04"},{os:"Ubuntu 24.04"},{os:"RHEL 9"},{}];
 const copy=structuredClone(rows);
 assert.deepEqual(technologyGroups(rows,"os"),[["Ubuntu",2],["RHEL",1],["Unknown",1]]);assert.deepEqual(rows,copy);
});
test("server full and preview tables include OS",()=>{
 assert.ok(cols("server").some(([key])=>key==="os"));assert.ok(cols("server",true).some(([key])=>key==="os"));
});

test("project summary preserves labels, includes unassigned and counts every record",()=>{
 const rows=[{project:"Open API"},{project:" Open API "},{project:"Docker Swarm project"},{project:"Docker project"},{project:""},{}];
 const copy=structuredClone(rows);
 assert.deepEqual(projectGroups(rows),[["Open API",2],["Unassigned",2],["Docker project",1],["Docker Swarm project",1]]);
 assert.equal(projectGroups(rows).reduce((sum,[,n])=>sum+n,0),rows.length);
 assert.deepEqual(rows,copy);
 assert.deepEqual(projectGroups([]),[]);
});

test("one Platform column, product and runtime in one cell",()=>{
 assert.equal(cols("server").filter(([key])=>key==="platform").length,1);
 assert.ok(!cols("server").some(([key])=>key==="appPlatform"));
 assert.deepEqual(platformFamilies("Strapi | Podman"),["Strapi","Podman"]);
 assert.deepEqual(technologyGroups([{platform:"Strapi | Podman"}],"platform"),[["Strapi",1]]);
 for(const [name,icon] of [["Apache Spark","apache-spark"],["Amazon RDS","rds"],["Amazon ECR","ecr"],["Amazon OpenSearch","opensearch"],["Bare Metal","baremetal"]]) assert.equal(technology(name,"platform").icon,icon);
});

test("specific services and Confluent retain the correct icon",()=>{
 for(const [label,icon] of [["Confluent Kafka","confluent"],["Amazon VPC Flow Logs","vpc-flow-logs"],["Amazon Route 53 DNS Firewall","dns-firewall"]])assert.equal(technology(label,"platform").icon,icon);
});
