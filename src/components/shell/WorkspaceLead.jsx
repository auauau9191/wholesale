export default function WorkspaceLead({
  title,
  note,
  image,
  caption,
  children,
  action,
  dark = false,
}) {
  return (
    <div className={dark ? "lw-lead lw-dark" : "lw-lead"}>
      <div className="lw-intro">
        <h1>{title}</h1>
        <p>{note}</p>
        {children}
      </div>
      <div className="lw-visual">
        <figure>
          <img src={image} alt="" />
          <figcaption>{caption}</figcaption>
        </figure>
        {action}
      </div>
    </div>
  );
}
