// Run only in the ephemeral platform runner checkout. Never reuse release IDs.
import {readFileSync,writeFileSync} from 'node:fs';
if (process.env.LOTWISE_HOST !== "lotwise-test.nurali-rustamov-projects.workers.dev" ||
    process.env.GITHUB_REF !== 'refs/heads/test/private-lab') throw Error('Test branch only');
function change(file, edits) {
 const path='platforms/'+file;
 let text=readFileSync(path,'utf8');
 for (const [a,b] of edits) {
  if(!text.includes(a))throw Error(file);
  text=text.replaceAll(a,b);
 }
 writeFileSync(path,text);
}
change('android/app/build.gradle',[['applicationId \"au.lotwise.member\"','applicationId \"au.lotwise.lab\"']]);
change('android/app/src/main/AndroidManifest.xml',[['label="Lotwise"','label="Lotwise Test"'],['name=".MainActivity"','name="au.lotwise.member.MainActivity"'],['android:autoVerify="true"','android:autoVerify="false"']]);
change('apple/project.yml',[['au.lotwise.member','au.lotwise.lab'],['DisplayName: Lotwise','DisplayName: Lotwise Test']]);
change('windows/AppxManifest.xml',[['Lotwise.Member.Preview','Lotwise.Lab.Preview'],['DisplayName="Lotwise"','DisplayName="Lotwise Test"'],['>Lotwise<','>Lotwise Test<']]);
change('windows/Launcher.cs',[['Title = "Lotwise"','Title = "Lotwise Test"'],['"Lotwise", "Web"','"LotwiseTest", "Web"']]);
