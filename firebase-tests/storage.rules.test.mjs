import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { deleteObject, getBytes, ref, uploadBytes } from "firebase/storage";
import { allowAppCheckInEmulatorRules } from "./rules-test-support.mjs";

const projectId = process.env.GCLOUD_PROJECT || "demo-bu-blood-bank";
const rules = allowAppCheckInEmulatorRules(
  await readFile(new URL("../storage.rules", import.meta.url), "utf8"),
);
const firestoreRules = allowAppCheckInEmulatorRules(
  await readFile(new URL("../firestore.rules", import.meta.url), "utf8"),
);
let environment;

before(async () => {
  environment = await initializeTestEnvironment({
    projectId,
    firestore: { rules: firestoreRules },
    storage: { rules },
  });
});

after(async () => {
  await environment?.cleanup();
});

async function seedUser(uid, membershipStatus = "approved", role = "member") {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), `users/${uid}`), { membershipStatus, role });
  });
}

function storage(uid, emailVerified = true) {
  return environment.authenticatedContext(uid, {
    email: `${uid}@example.invalid`,
    email_verified: emailVerified,
  }).storage();
}

const png = Uint8Array.from([137, 80, 78, 71]);

test("donation proof uploads are private to the owner and require approved membership", async () => {
  await seedUser("proof-owner");
  await seedUser("proof-outsider");
  await seedUser("proof-pending", "pending");
  await seedUser("proof-admin", "approved", "admin");
  await seedUser("proof-pending-admin", "pending", "admin");
  await seedUser("proof-super-admin", "suspended", "super_admin");
  const ownerRef = ref(storage("proof-owner"), "donation-proofs/proof-owner/proof.png");

  await assertSucceeds(uploadBytes(ownerRef, png, { contentType: "image/png" }));
  await assertSucceeds(getBytes(ownerRef));
  await assertSucceeds(getBytes(ref(storage("proof-admin"), "donation-proofs/proof-owner/proof.png")));
  await assertFails(getBytes(ref(storage("proof-super-admin"), "donation-proofs/proof-owner/proof.png")));
  await assertFails(getBytes(ref(storage("proof-pending-admin"), "donation-proofs/proof-owner/proof.png")));
  await assertFails(getBytes(ref(storage("proof-owner", false), "donation-proofs/proof-owner/proof.png")));
  await assertFails(getBytes(ref(storage("proof-outsider"), "donation-proofs/proof-owner/proof.png")));
  await assertFails(getBytes(ref(
    environment.unauthenticatedContext().storage(),
    "donation-proofs/proof-owner/proof.png",
  )));
  await assertFails(uploadBytes(
    ref(storage("proof-pending"), "donation-proofs/proof-pending/proof.png"),
    png,
    { contentType: "image/png" },
  ));
});

test("donation proof uploads enforce MIME and size limits and cannot be overwritten/deleted", async () => {
  await seedUser("proof-limits");
  const file = ref(storage("proof-limits"), "donation-proofs/proof-limits/proof.png");

  await assertFails(uploadBytes(file, png, { contentType: "text/plain" }));
  await assertFails(uploadBytes(
    ref(storage("proof-limits"), "donation-proofs/proof-limits/proof.txt"),
    png,
    { contentType: "image/png" },
  ));
  await assertFails(uploadBytes(
    ref(storage("proof-limits"), "donation-proofs/proof-limits/large.png"),
    new Uint8Array(5 * 1024 * 1024 + 1),
    { contentType: "image/png" },
  ));
  await assertSucceeds(uploadBytes(file, png, { contentType: "image/png" }));
  await assertFails(uploadBytes(file, png, { contentType: "image/png" }));
  await assertFails(deleteObject(ref(environment.authenticatedContext("proof-limits", {
    email: "proof-limits@example.invalid",
    email_verified: true,
  }).storage(), "donation-proofs/proof-limits/proof.png")));
});

test("profile avatars remain private to authenticated approved members and are size-limited", async () => {
  await seedUser("avatar-owner");
  await seedUser("avatar-viewer");
  await seedUser("avatar-pending", "pending");
  await seedUser("avatar-rejected", "rejected");
  await seedUser("avatar-suspended", "suspended");
  await seedUser("avatar-admin", "approved", "admin");
  await seedUser("avatar-super-admin", "approved", "super_admin");
  const avatar = ref(storage("avatar-owner"), "profile-avatars/avatar-owner/photo.png");
  const pendingAvatar = ref(storage("avatar-pending"), "profile-avatars/avatar-pending/photo.png");
  const rejectedAvatar = ref(storage("avatar-rejected"), "profile-avatars/avatar-rejected/photo.png");
  const suspendedAvatar = ref(storage("avatar-suspended"), "profile-avatars/avatar-suspended/photo.png");
  const adminOwnedAvatar = ref(storage("avatar-admin"), "profile-avatars/avatar-admin/photo.png");
  const superAdminOwnedAvatar = ref(storage("avatar-super-admin"), "profile-avatars/avatar-super-admin/photo.png");

  await assertSucceeds(uploadBytes(avatar, png, { contentType: "image/png" }));
  await assertSucceeds(getBytes(ref(storage("avatar-viewer"), "profile-avatars/avatar-owner/photo.png")));
  await environment.withSecurityRulesDisabled(async (context) => {
    await Promise.all([
      uploadBytes(
        ref(context.storage(), "profile-avatars/avatar-pending/photo.png"),
        png,
        { contentType: "image/png" },
      ),
      uploadBytes(
        ref(context.storage(), "profile-avatars/avatar-rejected/photo.png"),
        png,
        { contentType: "image/png" },
      ),
      uploadBytes(
        ref(context.storage(), "profile-avatars/avatar-suspended/photo.png"),
        png,
        { contentType: "image/png" },
      ),
      uploadBytes(
        ref(context.storage(), "profile-avatars/avatar-admin/photo.png"),
        png,
        { contentType: "image/png" },
      ),
      uploadBytes(
        ref(context.storage(), "profile-avatars/avatar-super-admin/photo.png"),
        png,
        { contentType: "image/png" },
      ),
    ]);
  });
  await assertFails(getBytes(pendingAvatar));
  await assertFails(uploadBytes(
    ref(storage("avatar-owner"), "profile-avatars/avatar-owner/large.png"),
    new Uint8Array(3 * 1024 * 1024 + 1),
    { contentType: "image/png" },
  ));
  await assertFails(getBytes(ref(storage("avatar-viewer", false), "profile-avatars/avatar-owner/photo.png")));

  await assertFails(deleteObject(ref(storage("avatar-viewer"), "profile-avatars/avatar-owner/photo.png")));
  await assertFails(deleteObject(ref(environment.unauthenticatedContext().storage(), "profile-avatars/avatar-owner/photo.png")));
  await assertFails(deleteObject(pendingAvatar));
  await assertFails(deleteObject(rejectedAvatar));
  await assertFails(deleteObject(suspendedAvatar));
  await assertSucceeds(getBytes(ref(storage("avatar-admin"), "profile-avatars/avatar-owner/photo.png")));
  await assertFails(deleteObject(ref(storage("avatar-admin"), "profile-avatars/avatar-owner/photo.png")));
  await assertSucceeds(deleteObject(avatar));
  await assertSucceeds(deleteObject(adminOwnedAvatar));
  await assertSucceeds(deleteObject(superAdminOwnedAvatar));
});

test("community attachments remain denied until an attachment feature is implemented", async () => {
  await seedUser("community-file-member");
  const filePath = "community-attachments/community-file-member/post.png";
  await environment.withSecurityRulesDisabled(async (context) => {
    await uploadBytes(ref(context.storage(), filePath), png, { contentType: "image/png" });
  });

  await assertFails(uploadBytes(
    ref(storage("community-file-member"), filePath),
    png,
    { contentType: "image/png" },
  ));
  await assertFails(getBytes(ref(storage("community-file-member"), filePath)));
});

test("unused user-documents storage paths are denied by default", async () => {
  await seedUser("documents-owner");
  await seedUser("documents-pending", "pending");
  await seedUser("documents-admin", "approved", "admin");
  const filePath = "user-documents/documents-owner/identity.pdf";
  await environment.withSecurityRulesDisabled(async (context) => {
    await uploadBytes(
      ref(context.storage(), filePath),
      new Uint8Array([37, 80, 68, 70]),
      { contentType: "application/pdf" },
    );
  });

  await assertFails(uploadBytes(
    ref(storage("documents-owner"), filePath),
    new Uint8Array([37, 80, 68, 70]),
    { contentType: "application/pdf" },
  ));
  await assertFails(getBytes(ref(storage("documents-owner"), filePath)));
  await assertFails(getBytes(ref(storage("documents-admin"), filePath)));
  await assertFails(getBytes(ref(storage("documents-pending"), filePath)));
});

test("gallery media requires explicit consent, an approved visible profile, and a matching record", async () => {
  await seedUser("gallery-owner");
  await seedUser("gallery-viewer");
  await seedUser("gallery-hidden-owner");
  await seedUser("gallery-pending", "pending");
  await seedUser("gallery-suspended-admin", "suspended", "super_admin");
  const photoId = "f97e7bef-b46f-4bb3-9c38-4e8cc5a6f05b";
  const hiddenPhotoId = "55a68025-c739-42d2-8b5e-1b23aacde9f4";
  const image = ref(storage("gallery-owner"), `donation-gallery/gallery-owner/${photoId}.png`);
  const hiddenImage = ref(
    storage("gallery-hidden-owner"),
    `donation-gallery/gallery-hidden-owner/${hiddenPhotoId}.png`,
  );
  await environment.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    await Promise.all([
      setDoc(doc(firestore, "donorProfiles/gallery-owner"), { availabilityStatus: "available" }),
      setDoc(doc(firestore, "donorProfiles/gallery-viewer"), { availabilityStatus: "available" }),
      setDoc(doc(firestore, "donorProfiles/gallery-hidden-owner"), { availabilityStatus: "hidden" }),
      setDoc(doc(firestore, `donationGallery/${photoId}`), {
        userId: "gallery-owner",
        storagePath: `gallery-owner/${photoId}.png`,
        isPublic: true,
        shareConsent: true,
      }),
      setDoc(doc(firestore, `donationGallery/${hiddenPhotoId}`), {
        userId: "gallery-hidden-owner",
        storagePath: `gallery-hidden-owner/${hiddenPhotoId}.png`,
        isPublic: true,
        shareConsent: true,
      }),
    ]);
  });
  await assertFails(uploadBytes(image, png, { contentType: "image/png" }));
  await assertSucceeds(uploadBytes(image, png, {
    contentType: "image/png",
    customMetadata: {
      shareConsent: "true",
      ownerUid: "gallery-owner",
      galleryId: photoId,
    },
  }));
  await assertSucceeds(getBytes(image));
  await assertSucceeds(getBytes(ref(storage("gallery-viewer"), `donation-gallery/gallery-owner/${photoId}.png`)));
  await assertFails(getBytes(ref(storage("gallery-suspended-admin"), `donation-gallery/gallery-owner/${photoId}.png`)));
  await assertFails(getBytes(ref(storage("gallery-viewer"), `donation-gallery/gallery-hidden-owner/${hiddenPhotoId}.png`)));
  await assertSucceeds(uploadBytes(hiddenImage, png, {
    contentType: "image/png",
    customMetadata: {
      shareConsent: "true",
      ownerUid: "gallery-hidden-owner",
      galleryId: hiddenPhotoId,
    },
  }));
  await assertSucceeds(getBytes(hiddenImage));
  await assertFails(deleteObject(image));
  await assertFails(uploadBytes(
    ref(storage("gallery-pending"), "donation-gallery/gallery-pending/photo.png"),
    png,
    {
      contentType: "image/png",
      customMetadata: {
        shareConsent: "true",
        ownerUid: "gallery-pending",
        galleryId: "fa9fd5c8-8ee8-48ef-b4cc-a764f07101cb",
      },
    },
  ));
});
