export type HealthStatus = {
  status: "ok";
  service: string;
};

export type NewsletterSubscriptionRecord = {
  id: string;
  email: string;
  status: "PENDING" | "SUBSCRIBED" | "UNSUBSCRIBED";
  requestedAt: string;
  subscribedAt: string | null;
  unsubscribedAt: string | null;
};

export type AppointmentStatus = "PENDING" | "ACCEPTED" | "REJECTED";
export type AppointmentEmailStatus = "QUEUED" | "SENT" | "FAILED";

export type AppointmentRecord = {
  id: string;
  name: string;
  email: string;
  contact: string;
  address: string;
  city: string;
  pincode: string;
  requirement: string;
  status: AppointmentStatus;
  decidedAt: string | null;
  adminEmailRecipient: string | null;
  adminEmailStatus: AppointmentEmailStatus;
  adminEmailError: string | null;
  customerEmailStatus: AppointmentEmailStatus | null;
  customerEmailError: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AboutPageImage = { src: string; alt: string };

export type HomepageAbout = {
  heading: string;
  subtitle: string;
  description: string;
  image: AboutPageImage;
  buttonLabel: string;
};

export type AboutPageLayout = {
  homepage: HomepageAbout;
  hero: AboutPageImage;
  journeyImage: AboutPageImage;
  journeyHeading: string;
  storyImage: AboutPageImage;
  storyHeading: string;
  storyHtml: string;
  craftImage: AboutPageImage;
  craftHeading: string;
  craftHtml: string;
};
