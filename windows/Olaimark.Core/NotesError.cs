namespace Olaimark.Core;

/// <summary>A problem that can be shown to the person as it is.</summary>
public sealed class NotesError(string message) : Exception(message);
